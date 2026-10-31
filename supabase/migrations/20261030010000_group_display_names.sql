-- Additive presentation metadata only: no snapshot, taxonomy or content DML.
alter table public.quiz_editions add column display_name text
  check (display_name is null or (length(btrim(display_name)) between 1 and 200 and display_name=btrim(display_name)));

create function public.rename_quiz_group(group_id uuid, expected_version timestamptz,
  expected_active_revision uuid, group_name text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare edition public.quiz_editions;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if group_name is null or length(btrim(group_name)) not between 1 and 200 or group_name<>btrim(group_name) then
    raise exception 'Inserisci un nome del gruppo valido.' using errcode='22023';
  end if;
  -- Same parent order as publication/import/lifecycle; stale checks cover both
  -- metadata and active revision. No revision row is modified.
  perform q.id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    where e.id=group_id for share of q;
  select * into edition from public.quiz_editions e where e.id=group_id for update;
  if not found or expected_version is null or edition.updated_at is distinct from expected_version
    or edition.active_revision_id is distinct from expected_active_revision then
    raise exception 'Il gruppo è cambiato. Riapri la gestione.' using errcode='P0002';
  end if;
  update public.quiz_editions set display_name=group_name,
    updated_at=greatest(clock_timestamp(),edition.updated_at+interval '1 microsecond') where id=group_id;
  insert into public.edition_lifecycle_metadata(edition_id,lifecycle_by) values(group_id,auth.uid())
    on conflict on constraint edition_lifecycle_metadata_pkey do update set lifecycle_by=auth.uid();
  return group_id;
end;
$$;
revoke all on function public.rename_quiz_group(uuid,timestamptz,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.rename_quiz_group(uuid,timestamptz,uuid,text) to authenticated;
