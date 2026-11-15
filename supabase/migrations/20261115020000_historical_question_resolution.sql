-- S-QS-04: compatible pinned resolution only. No population, FK removal or activation.
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Owner/definer composition only. Also permits owner testing against certified
-- legacy companions; this does not change registry dispatch or publication guards.
create function private.qs_version_attempt_items(pinned_edition uuid, pinned_revision uuid, selected_questions text[])
returns table(question_id text, type text, prompt text, metadata jsonb, options jsonb,
  correct_option_id text, accepted_answers text[], explanation text, "position" bigint)
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare storage private.revision_storage; expected integer; actual integer;
begin
  expected:=cardinality(selected_questions);
  if expected is null or expected not between 1 and 5000 or
    (select count(distinct id) from unnest(selected_questions) s(id))<>expected then
    raise exception 'Selezione delle domande non valida.' using errcode='22023';
  end if;
  select * into storage from private.revision_storage s where s.revision_id=pinned_revision and s.edition_id=pinned_edition;
  if not found or storage.state<>'ready' or storage.verified_at is null or storage.verified_count is null
    or storage.verified_digest is null or (storage.backend='legacy' and storage.verified_digest is distinct from storage.source_digest) then
    raise exception 'Riferimenti storici non certificati.' using errcode='23514';
  end if;
  -- No visibility/current-pointer requirement: the exact retained snapshot wins.
  if not exists(select 1 from public.edition_revisions r where r.id=pinned_revision
    and r.edition_id=pinned_edition and r.status='published') then
    raise exception 'Revisione non disponibile.' using errcode='23503';
  end if;
  return query select v.question_id,v.type,v.prompt,v.metadata,v.options,
    k.correct_option_id,k.accepted_answers,k.explanation,m.position
    from unnest(selected_questions) with ordinality s(id,n)
    join private.revision_question_memberships m on m.revision_id=pinned_revision and m.question_id=s.id and m.edition_id=pinned_edition
    join private.question_versions v on v.version_id=m.version_id and v.edition_id=m.edition_id and v.question_id=m.question_id and v.type=m.type
    join private.question_version_keys k on k.version_id=v.version_id and k.edition_id=v.edition_id and k.question_id=v.question_id and k.type=v.type
    order by s.n;
  get diagnostics actual = row_count;
  if actual<>expected then
    raise exception 'Riferimento storico incompleto.' using errcode='23503';
  end if;
  -- Certified legacy companions may never disagree with the authoritative source.
  if storage.backend='legacy' and exists(
    select 1 from unnest(selected_questions) s(id)
    join private.revision_question_memberships m on m.revision_id=pinned_revision and m.question_id=s.id
    join private.question_versions v on v.version_id=m.version_id
    join private.question_version_keys k on k.version_id=v.version_id
    left join public.revision_questions q on q.revision_id=m.revision_id and q.question_id=m.question_id
    left join public.revision_answer_keys a on a.revision_id=q.revision_id and a.question_id=q.question_id and a.type=q.type
    where q.question_id is null or a.question_id is null or
      row(q.type,q.prompt,q.metadata,q.options,q.position::bigint,a.correct_option_id,a.accepted_answers,a.explanation)
      is distinct from row(v.type,v.prompt,v.metadata,v.options,m.position,k.correct_option_id,k.accepted_answers,k.explanation)
  ) then raise exception 'Riferimenti storici in conflitto.' using errcode='23514'; end if;
end;
$$;

create function private.qs_attempt_items(pinned_edition uuid, pinned_revision uuid, selected_questions text[])
returns table(question_id text, type text, prompt text, metadata jsonb, options jsonb,
  correct_option_id text, accepted_answers text[], explanation text, "position" bigint)
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare storage private.revision_storage;
begin
  select * into storage from private.revision_storage s where s.revision_id=pinned_revision;
  if found then
    if storage.edition_id is distinct from pinned_edition then
      raise exception 'Riferimenti storici in conflitto.' using errcode='23514';
    end if;
    if storage.backend='versions' then
      -- Never fall back when an expected version reference is unavailable.
      return query select * from private.qs_version_attempt_items(pinned_edition,pinned_revision,selected_questions);
      return;
    end if;
    if storage.state='ready' then
      perform 1 from private.qs_version_attempt_items(pinned_edition,pinned_revision,selected_questions);
    end if;
  end if;
  -- Explicit pre-registry / copying-legacy compatibility; not a version fallback.
  return query select q.question_id,q.type,q.prompt,q.metadata,q.options,
    k.correct_option_id,k.accepted_answers,k.explanation,q.position::bigint
    from unnest(selected_questions) with ordinality s(id,n)
    join public.edition_revisions r on r.id=pinned_revision and r.edition_id=pinned_edition and r.status='published'
    join public.revision_questions q on q.revision_id=r.id and q.question_id=s.id
    join public.revision_answer_keys k on k.revision_id=q.revision_id and k.question_id=q.question_id and k.type=q.type
    where cardinality(selected_questions) between 1 and 5000 order by s.n;
end;
$$;
revoke all on function private.qs_version_attempt_items(uuid,uuid,text[]), private.qs_attempt_items(uuid,uuid,text[])
  from public,anon,authenticated,service_role;

create or replace function public.get_attempt_grading_items(pinned_edition uuid,pinned_revision uuid,selected_questions text[])
returns jsonb language sql stable security definer set search_path='' set statement_timeout='15s' as $$
  select coalesce(jsonb_agg(jsonb_build_object('questionId',q.question_id,'type',q.type,'options',q.options,
    'correctOptionId',q.correct_option_id,'acceptedAnswers',q.accepted_answers,'explanation',q.explanation) order by s.n),'[]'::jsonb)
  from private.qs_attempt_items(pinned_edition,pinned_revision,selected_questions) q
  join unnest(selected_questions) with ordinality s(id,n) on s.id=q.question_id;
$$;

-- Preserve the current persistence algorithm, eligibility, erasure and replay checks.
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
  question record;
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
    select * into question from private.qs_attempt_items(pinned_edition,pinned_revision,array[item->>'questionId']);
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

create or replace function public.get_my_attempt(target_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  if not coalesce(private.is_approved_learner(),false) then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  -- Only keys for questions actually answered in this caller's completed attempt.
  -- No active-revision/visibility join: retained historical snapshots remain usable.
  return (select jsonb_build_object('id',a.id,'edition_id',a.edition_id,'title',r.title,'group_number',e.number,'family_title',family.title,
    'revision_number',r.number,'submitted_at',a.submitted_at,'item_count',a.item_count,'correct_count',a.correct_count,
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,
      'position',aa.position,'options',q.options,'option_order',aa.option_order,'answer',aa.response,
      'correct',aa.is_correct,'correct_answers',case when q.type='multiple-choice' then jsonb_build_array(q.correct_option_id) else to_jsonb(q.accepted_answers) end,
      'explanation',q.explanation) order by aa.position)
    from public.attempt_answers aa
    join lateral private.qs_attempt_items(a.edition_id,a.revision_id,array[aa.question_id]) q on q.question_id=aa.question_id
    where aa.attempt_id=a.id and aa.revision_id=a.revision_id),'[]'::jsonb))
    from public.attempts a join public.edition_revisions r on r.id=a.revision_id and r.edition_id=a.edition_id and r.status='published'
    join public.quiz_editions e on e.id=a.edition_id join public.quizzes family on family.id=e.quiz_id
    where a.id=target_id and a.user_id=auth.uid());
end;
$$;
