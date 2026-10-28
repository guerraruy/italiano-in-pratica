-- Explicit grants plus default-deny RLS. Never use JWT metadata as a role source.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
revoke create on schema public from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated, service_role;
-- Schema-local REVOKE cannot remove PostgreSQL's global PUBLIC EXECUTE default.
-- Remove it for this migration owner, then clear Supabase's schema-local grants.
alter default privileges for role postgres revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema private revoke execute on functions from public;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.role='admin' and p.approval_status='approved'
      and u.email_confirmed_at is not null);
$$;
create function private.is_approved_learner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.role='student' and p.approval_status='approved'
      and u.email_confirmed_at is not null);
$$;
-- No account ID parameter: this projection can only describe the authenticated caller.
create function private.my_account_status()
returns table(role text, approval_status text, email_verified boolean)
language sql stable security definer set search_path = '' as $$
  select p.role, p.approval_status, u.email_confirmed_at is not null
  from public.profiles p join auth.users u on u.id=p.id where p.id=auth.uid();
$$;
revoke all on function private.is_admin(), private.is_approved_learner(), private.my_account_status()
  from public, anon, authenticated, service_role;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_approved_learner(), private.my_account_status() to authenticated;
create function public.get_my_account_status()
returns table(role text, approval_status text, email_verified boolean)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_account_status();
$$;
revoke all on function public.get_my_account_status() from public, anon, authenticated, service_role;
grant execute on function public.get_my_account_status() to authenticated;

-- Signup metadata is deliberately ignored, including role/status/display name.
create function private.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id) values (NEW.id);
  return NEW;
end;
$$;
revoke all on function private.create_profile() from public, anon, authenticated, service_role;
create trigger create_student_profile after insert on auth.users
  for each row execute function private.create_profile();

create function private.guard_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if NEW.approval_status is distinct from OLD.approval_status then
    if auth.uid() is not null and (not private.is_admin() or OLD.role='admin') then
      raise exception 'Operazione non autorizzata.' using errcode='42501';
    end if;
    if NEW.approval_status='approved' and not exists (
      select 1 from auth.users where id=NEW.id and email_confirmed_at is not null
    ) then
      raise exception 'Verifica prima il tuo indirizzo email.' using errcode='23514';
    end if;
    if auth.uid() is not null then
      insert into public.account_approval_events(applicant_id, actor_id, previous_status, new_status)
      values (OLD.id, auth.uid(), OLD.approval_status, NEW.approval_status);
      NEW.updated_at := now();
    end if;
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_approval() from public, anon, authenticated, service_role;
create trigger guard_account_approval before update on public.profiles
  for each row execute function private.guard_approval();

do $$
declare t text;
begin
  foreach t in array array['profiles','quizzes','quiz_editions','edition_revisions','revision_questions',
    'revision_answer_keys','attempts','attempt_answers','account_approval_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role',t);
  end loop;
end;
$$;

grant select on public.quizzes, public.quiz_editions, public.revision_questions to anon, authenticated;
create policy public_quizzes on public.quizzes for select to anon, authenticated using (
  exists (select 1 from public.quiz_editions e where e.quiz_id=quizzes.id and e.visibility='published')
);
create policy public_editions on public.quiz_editions for select to anon, authenticated
  using (visibility='published');
create policy public_questions on public.revision_questions for select to anon, authenticated using (
  exists (select 1 from public.quiz_editions e where e.active_revision_id=revision_questions.revision_id and e.visibility='published')
);

-- Intentional owner-executed projection: underlying revisions are admin-only.
-- The explicit join/filter and column list protect drafts, editor IDs and provenance.
create view public.published_revisions with (security_barrier=true) as
  select r.id, r.edition_id, r.number, r.schema_version, r.title, r.settings, r.filters
  from public.edition_revisions r join public.quiz_editions e on e.active_revision_id=r.id and e.id=r.edition_id
  where e.visibility='published' and r.status='published';
revoke all on public.published_revisions from public, anon, authenticated, service_role;
grant select on public.published_revisions to anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['quizzes','quiz_editions','edition_revisions','revision_questions','revision_answer_keys'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated',t);
    execute format('create policy admin_content on public.%I for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))',t);
  end loop;
end;
$$;

grant select on public.profiles, public.attempts, public.attempt_answers, public.account_approval_events to authenticated;
grant update (approval_status) on public.profiles to authenticated;
create policy own_profile on public.profiles for select to authenticated
  using (id=(select auth.uid()) and (select private.is_approved_learner()));
create policy admin_profiles on public.profiles for select to authenticated using ((select private.is_admin()));
create policy admin_approval on public.profiles for update to authenticated
  using (role='student' and (select private.is_admin()))
  with check (role='student' and (select private.is_admin()));
create policy own_attempts on public.attempts for select to authenticated
  using (user_id=(select auth.uid()) and (select private.is_approved_learner()));
create policy own_answers on public.attempt_answers for select to authenticated using (
  (select private.is_approved_learner()) and exists (
    select 1 from public.attempts a where a.id=attempt_answers.attempt_id and a.user_id=(select auth.uid())
  )
);
create policy admin_approval_events on public.account_approval_events for select to authenticated
  using ((select private.is_admin()));
-- No client history writes (including admins), role writes, profile inserts/deletes,
-- audit writes or service-role grants. Future trusted grading gets its own scope.
