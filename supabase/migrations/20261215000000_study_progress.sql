-- One bounded snapshot per approved account. No raw submissions or quiz attempts.
create table private.conjugation_progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  outcomes jsonb not null check (jsonb_typeof(outcomes) = 'object' and octet_length(outcomes::text) <= 2097152)
);
alter table private.conjugation_progress enable row level security;
revoke all on private.conjugation_progress from public, anon, authenticated, service_role;

-- The server derives target from Auth and grades the current published slots.
-- A NULL replacement reads. Even a global clear rotates the version so that
-- a delayed request cannot resurrect a cleared history.
create function public.study_progress(target uuid, expected uuid, replacement jsonb)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout='4s' as $$
declare
  current_version uuid;
  previous jsonb;
begin
  perform 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=target and p.approval_status='approved' and u.email_confirmed_at is not null
    for update of p;
  if not found or exists (select 1 from private.account_erasure_requests r where r.user_id=target) then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  select version, outcomes into current_version, previous from private.conjugation_progress where user_id=target;
  if replacement is null then
    return jsonb_build_object('version',current_version,'history',coalesce(previous,'{}'::jsonb));
  end if;
  if current_version is distinct from expected then
    raise exception 'Statistiche aggiornate.' using errcode='40001';
  end if;
  if jsonb_typeof(replacement) <> 'object' or octet_length(replacement::text) > 2097152 then
    raise exception 'Dati non validi.' using errcode='22023';
  end if;
  if exists (select from jsonb_each(replacement) e
      where jsonb_typeof(e.value)<>'string' or (e.value #>> '{}') !~ '^[01]{1,5}$'
        or jsonb_typeof(e.key::jsonb)<>'array' or jsonb_array_length(e.key::jsonb)<>4) then
    raise exception 'Dati non validi.' using errcode='22023';
  end if;
  insert into private.conjugation_progress(user_id,outcomes) values(target,replacement)
    on conflict (user_id) do update set outcomes=excluded.outcomes, version=excluded.version
    returning version into current_version;
  return jsonb_build_object('version',current_version);
end;
$$;
revoke all on function public.study_progress(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.study_progress(uuid,uuid,jsonb) to service_role;
