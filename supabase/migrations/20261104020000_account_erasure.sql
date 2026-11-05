-- Self-service recovery state; no personal content or plaintext credentials.
-- Deliberately no user FK: survives Auth deletion until completion is verified.
create table private.account_erasure_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  requested_at timestamptz not null default clock_timestamp()
);
alter table private.account_erasure_requests enable row level security;
revoke all on private.account_erasure_requests from public, anon, authenticated, service_role;

create or replace function private.is_approved_learner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.role='student' and p.approval_status='approved'
      and u.email_confirmed_at is not null
      and not exists (select 1 from private.account_erasure_requests r where r.user_id=p.id));
$$;

-- Profile locks serialize request creation with saves and approval transitions.
-- Freeze pending identities: no role upgrade or misleading approval audit during erasure.
create function private.guard_erasing_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.account_erasure_requests where user_id=OLD.id) then
    raise exception 'Eliminazione in corso.' using errcode='42501';
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_erasing_profile() from public,anon,authenticated,service_role;
create trigger guard_erasing_profile before update on public.profiles
  for each row execute function private.guard_erasing_profile();

create function public.begin_account_erasure(target uuid) returns uuid
language plpgsql security definer set search_path = '' set lock_timeout='5s' set statement_timeout='15s' as $$
declare request_id uuid;
begin
  perform 1 from public.profiles where id=target and role='student' for update;
  if not found then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  -- Never erase an administrator's operational attribution, even after an
  -- out-of-band role change. JSON audit identities have no FK of their own.
  if exists (select 1 from public.account_approval_events where actor_id=target)
    or exists (select 1 from public.edition_revisions where edited_by=target
      or incremental_imports @> jsonb_build_array(jsonb_build_object('actor',target::text)))
    or exists (select 1 from public.edition_lifecycle_metadata where lifecycle_by=target) then
    raise exception 'Richiesta da verificare con il titolare.' using errcode='42501';
  end if;
  insert into private.account_erasure_requests(user_id) values(target)
    on conflict (user_id) do nothing;
  select id into request_id from private.account_erasure_requests where user_id=target;
  return request_id;
end;
$$;

-- Read-only privileged recovery probe. Identifiers come only from the signed
-- operation receipt, never from the public request body.
create function public.account_erasure_state(target uuid, request_id uuid) returns text
language plpgsql stable security definer set search_path = '' set statement_timeout='15s' as $$
begin
  if exists (select 1 from private.account_erasure_requests where user_id=target and id=request_id) then
    if exists (select 1 from auth.users where id=target) then
      if not exists (select 1 from public.profiles where id=target and role='student') then
        raise exception 'Operazione non autorizzata.' using errcode='42501';
      end if;
      return 'pending';
    end if;
    return 'verify';
  end if;
  if exists (select 1 from auth.users where id=target) then
    raise exception 'Richiesta non disponibile.' using errcode='42501';
  end if;
  if exists (select 1 from private.account_erasure_requests where user_id=target) then
    raise exception 'Richiesta non disponibile.' using errcode='42501';
  end if;
  return 'completed';
end;
$$;

create function public.finish_account_erasure(target uuid, request_id uuid) returns boolean
language plpgsql security definer set search_path = '' set lock_timeout='5s' set statement_timeout='15s' as $$
begin
  if exists (select 1 from auth.users where id=target)
    or exists (select 1 from public.profiles where id=target)
    or exists (select 1 from public.attempts where user_id=target)
    or exists (select 1 from public.account_approval_events where applicant_id=target)
    or exists (select 1 from auth.identities where user_id=target)
    or exists (select 1 from auth.sessions where user_id=target)
    or exists (select 1 from auth.refresh_tokens where user_id=target::text) then
    return false;
  end if;
  -- attempt_answers cannot survive their required attempt FK. Auth audit/flow
  -- records are provider-managed residuals, explicitly disclosed, not SQL-purged.
  delete from private.account_erasure_requests where user_id=target and id=request_id;
  return true;
end;
$$;

alter function public.begin_account_erasure(uuid) owner to postgres;
alter function public.account_erasure_state(uuid,uuid) owner to postgres;
alter function public.finish_account_erasure(uuid,uuid) owner to postgres;
revoke all on function public.begin_account_erasure(uuid), public.account_erasure_state(uuid,uuid),
  public.finish_account_erasure(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_account_erasure(uuid), public.account_erasure_state(uuid,uuid),
  public.finish_account_erasure(uuid,uuid) to service_role;

-- Preserve trusted validation/idempotency. Add erasure eligibility *after* the
-- existing shared profile lock so a concurrent request cannot resurrect history.
-- Trusted server composition only: signature/session/identity and the existing
-- TypeScript scorer are authoritative. No API-role table writes or RLS changes.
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
      or length(item->>'answer') > 10000 or (item->>'answer') !~ '[^[:space:]]'
      or jsonb_typeof(item->'correct') is distinct from 'boolean' then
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
        or not (item->'optionOrder' @> jsonb_build_array(item->>'answer')) then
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
revoke all on function public.save_graded_attempt(uuid,uuid,uuid,uuid,jsonb,bigint,integer,integer,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_graded_attempt(uuid,uuid,uuid,uuid,jsonb,bigint,integer,integer,jsonb) to service_role;
