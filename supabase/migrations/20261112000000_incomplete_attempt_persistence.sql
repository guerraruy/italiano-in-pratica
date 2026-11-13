-- S-UI-02: retain every selected item, including unanswered/incorrect responses.
-- Function-only forward migration based on the erasure-aware definition.
-- No table/data/RLS/ACL changes. CREATE OR REPLACE preserves owner and privileges.
create or replace function public.save_graded_attempt(
  learner_id uuid, attempt_id uuid, pinned_edition uuid, pinned_revision uuid,
  selected_filters jsonb, started_seconds bigint, total_items integer,
  correct_items integer, graded_items jsonb
) returns uuid
language plpgsql security definer set search_path = ''
set lock_timeout = '5s' set statement_timeout = '15s' as $$
declare
  existing public.attempts;
  stored_items jsonb;
  item jsonb;
  question public.revision_questions;
  eligible boolean;
  unanswered boolean;
begin
  -- Parent locks also serialize with permanent group deletion. Published status,
  -- not today's active pointer/visibility, governs the original pinned revision.
  perform 1 from public.quiz_editions where id=pinned_edition for key share;
  perform 1 from public.edition_revisions
    where id=pinned_revision and edition_id=pinned_edition and status='published' for key share;
  if not found then raise exception 'Revisione non disponibile.' using errcode='23503'; end if;
  -- Same profile -> Auth lock order as approval. Suspension/verification changes
  -- cannot pass between this live eligibility check and the transaction commit.
  select role='student' and approval_status='approved' into eligible
    from public.profiles where id=learner_id for share;
  if eligible is distinct from true or exists (select 1 from private.account_erasure_requests where user_id=learner_id) then
    raise exception 'Salvataggio non autorizzato.' using errcode='42501';
  end if;
  select email_confirmed_at is not null into eligible from auth.users where id=learner_id for share;
  if eligible is distinct from true then
    raise exception 'Salvataggio non autorizzato.' using errcode='42501';
  end if;
  if attempt_id is null or jsonb_typeof(selected_filters) is distinct from 'object'
    or started_seconds is null or started_seconds < 0 or to_timestamp(started_seconds) > statement_timestamp()
    or total_items is null or total_items not between 1 and 5000
    or correct_items is null or correct_items not between 0 and total_items
    or jsonb_typeof(graded_items) is distinct from 'array' then
    raise exception 'Risultato non valido.' using errcode='23514';
  end if;
  if jsonb_array_length(graded_items) <> total_items
    or (select count(distinct value->>'questionId') from jsonb_array_elements(graded_items)) <> total_items then
    raise exception 'Conteggio non valido.' using errcode='23514';
  end if;
  for item in select value from jsonb_array_elements(graded_items) loop
    if jsonb_typeof(item) is distinct from 'object'
      or not (item ?& array['questionId','answer','correct','optionOrder'])
      or item - array['questionId','answer','correct','optionOrder'] <> '{}'
      or jsonb_typeof(item->'questionId') is distinct from 'string'
      or jsonb_typeof(item->'answer') is distinct from 'string'
      or length(item->>'answer') > 10000
      or jsonb_typeof(item->'correct') is distinct from 'boolean' then
      raise exception 'Risposta non valida.' using errcode='23514';
    end if;
    -- Exactly ECMAScript String.trim whitespace (normalizeAnswer blankness).
    -- Preserve raw text; an unanswered item is never a correct/submitted answer.
    unanswered := pg_catalog.btrim(item->>'answer', U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') = '';
    if (unanswered and item->'correct' <> 'false'::jsonb)
      or (not unanswered and (item->>'answer') !~ '[^[:space:]]') then
      raise exception 'Risposta non valida.' using errcode='23514';
    end if;
    select * into question from public.revision_questions
      where revision_id=pinned_revision and question_id=item->>'questionId';
    if not found then raise exception 'Domanda non disponibile.' using errcode='23503'; end if;
    if question.type='text-input' then
      if item->'optionOrder' <> 'null'::jsonb then
        raise exception 'Ordine non valido.' using errcode='23514';
      end if;
    else
      if jsonb_typeof(item->'optionOrder') is distinct from 'array' then
        raise exception 'Ordine non valido.' using errcode='23514';
      end if;
      if jsonb_array_length(item->'optionOrder') <> jsonb_array_length(question.options)
        or (select count(distinct value) from jsonb_array_elements(item->'optionOrder')) <> jsonb_array_length(question.options)
        or exists (select 1 from jsonb_array_elements(item->'optionOrder') o
          where jsonb_typeof(o) <> 'string' or not exists (
            select 1 from jsonb_array_elements(question.options) p where p->'id'=o))
        or (not unanswered and not (item->'optionOrder' @> jsonb_build_array(item->>'answer'))) then
        raise exception 'Opzioni non valide.' using errcode='23514';
      end if;
    end if;
  end loop;
  if (select count(*) from jsonb_array_elements(graded_items) where value->'correct'='true'::jsonb) <> correct_items then
    raise exception 'Punteggio non valido.' using errcode='23514';
  end if;
  -- The signed attempt UUID is the existing primary key. Concurrent equal
  -- deliveries wait on uniqueness; the next statement sees the committed winner.
  insert into public.attempts(id,user_id,edition_id,revision_id,filters,started_at,submitted_at,item_count,correct_count)
    values(attempt_id,learner_id,pinned_edition,pinned_revision,selected_filters,
      to_timestamp(started_seconds),statement_timestamp(),total_items,correct_items)
    on conflict (id) do nothing;
  if found then
    insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct,option_order)
      select attempt_id,pinned_revision,value->>'questionId',(ordinality-1)::integer,
        value->>'answer',(value->>'correct')::boolean,nullif(value->'optionOrder','null'::jsonb)
      from jsonb_array_elements(graded_items) with ordinality;
  else
    select * into existing from public.attempts where id=attempt_id;
    select jsonb_agg(jsonb_build_object('questionId',question_id,'answer',response,
      'correct',is_correct,'optionOrder',option_order) order by position)
      into stored_items from public.attempt_answers where attempt_answers.attempt_id=save_graded_attempt.attempt_id;
    if existing.user_id is distinct from learner_id or existing.edition_id is distinct from pinned_edition
      or existing.revision_id is distinct from pinned_revision or existing.filters is distinct from selected_filters
      or existing.started_at is distinct from to_timestamp(started_seconds)
      or existing.item_count is distinct from total_items or existing.correct_count is distinct from correct_items
      or stored_items is distinct from graded_items then
      raise exception 'Invio in conflitto.' using errcode='23505';
    end if;
  end if;
  return attempt_id;
end;
$$;
