-- Student administration reuses the existing live authorization and audit trigger.
-- Owners retain out-of-band provisioning; API roles cannot choose an actor/role.
create or replace function private.guard_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if NEW.approval_status is distinct from OLD.approval_status then
    if auth.uid() is not null then
      if not private.is_admin() or OLD.role <> 'student' or NEW.role <> 'student'
        or OLD.id = auth.uid() then
        raise exception 'Operazione non autorizzata.' using errcode='42501';
      end if;
      if not ((OLD.approval_status='pending' and NEW.approval_status in ('approved','rejected'))
        or (OLD.approval_status='approved' and NEW.approval_status='suspended')
        or (OLD.approval_status='suspended' and NEW.approval_status='approved')) then
        raise exception 'Passaggio di stato non consentito.' using errcode='23514';
      end if;
    end if;
    -- Serialize approval with changes to the trusted Auth verification row.
    if NEW.approval_status='approved' then
      perform 1 from auth.users where id=NEW.id and email_confirmed_at is not null for share;
      if not found then
        raise exception 'Verifica prima il tuo indirizzo email.' using errcode='23514';
      end if;
    end if;
    if auth.uid() is not null then
      insert into public.account_approval_events(applicant_id,actor_id,previous_status,new_status)
      values (OLD.id,auth.uid(),OLD.approval_status,NEW.approval_status);
      NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
    end if;
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_approval() from public, anon, authenticated, service_role;

-- Auth email is unavailable through ordinary profile RLS. Expose only this
-- bounded, independently admin-authorized projection, never auth.users itself.
create function public.list_student_accounts(filter_status text, after_id uuid default null)
returns table(id uuid,email text,approval_status text,email_verified boolean,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if filter_status is null or filter_status not in ('pending','approved','rejected','suspended') then
    raise exception 'Filtro non valido.' using errcode='22023';
  end if;
  return query select p.id,u.email::text,p.approval_status,u.email_confirmed_at is not null,p.created_at,p.updated_at
    from public.profiles p join auth.users u on u.id=p.id
    where p.role='student' and p.approval_status=filter_status and (after_id is null or p.id>after_id)
    order by p.id limit 21;
end;
$$;
alter function public.list_student_accounts(text,uuid) owner to postgres;
revoke all on function public.list_student_accounts(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_student_accounts(text,uuid) to authenticated;
create index profiles_student_queue_idx on public.profiles(approval_status,id) where role='student';

create function public.transition_student_account(student_id uuid, expected_status text, expected_version timestamptz, desired_status text)
returns void language plpgsql security invoker set search_path = '' set lock_timeout = '5s' as $$
declare current_profile public.profiles%rowtype;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  select * into current_profile from public.profiles where id=student_id and role='student' for update;
  if not found or student_id=auth.uid() then raise exception 'Studente non disponibile.' using errcode='P0002'; end if;
  if expected_status is null or expected_version is null or desired_status is null
    or current_profile.approval_status is distinct from expected_status
    or current_profile.updated_at is distinct from expected_version then
    raise exception 'Stato cambiato. Aggiorna la lista.' using errcode='P0002';
  end if;
  -- The single transition policy and verification/audit live in the trigger,
  -- protecting direct column updates as well. A no-op is never a success event.
  if desired_status=expected_status then raise exception 'Stato già aggiornato.' using errcode='P0002'; end if;
  update public.profiles set approval_status=desired_status where id=student_id;
end;
$$;
revoke all on function public.transition_student_account(uuid,text,timestamptz,text) from public, anon, authenticated, service_role;
grant execute on function public.transition_student_account(uuid,text,timestamptz,text) to authenticated;
