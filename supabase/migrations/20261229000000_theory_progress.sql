-- A missing row means unstudied. A learner may mark a lesson without rating it.
create table private.theory_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  lesson_slug text not null check (length(lesson_slug) <= 120 and lesson_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  state text not null check (state in ('studied','review','practice','mastered')),
  primary key (user_id, lesson_slug)
);
alter table private.theory_progress enable row level security;
revoke all on private.theory_progress from public, anon, authenticated, service_role;

-- The server derives target from Auth and checks the published Markdown slug.
-- A null lesson reads all marks. A null replacement clears one lesson only.
create function public.theory_progress(target uuid, lesson text, expected text, replacement text)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '4s' as $$
declare
  previous text;
begin
  perform 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = target and p.approval_status = 'approved' and u.email_confirmed_at is not null
    for update of p;
  if not found or exists (select from private.account_erasure_requests r where r.user_id = target) then
    raise exception 'Operazione non autorizzata.' using errcode = '42501';
  end if;
  if lesson is null then
    if expected is not null or replacement is not null then
      raise exception 'Lezione mancante.' using errcode = '22023';
    end if;
  else
    select state into previous from private.theory_progress where user_id = target and lesson_slug = lesson;
    if previous is distinct from expected then
      raise exception 'Progressi aggiornati.' using errcode = '40001';
    end if;
    if replacement is null then
      delete from private.theory_progress where user_id = target and lesson_slug = lesson;
    else
      insert into private.theory_progress (user_id, lesson_slug, state)
        values (target, lesson, replacement)
        on conflict (user_id, lesson_slug) do update set state = excluded.state;
    end if;
  end if;
  return (select coalesce(jsonb_object_agg(lesson_slug, state), '{}'::jsonb)
          from private.theory_progress where user_id = target);
end;
$$;
revoke all on function public.theory_progress(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.theory_progress(uuid,text,text,text) to service_role;
