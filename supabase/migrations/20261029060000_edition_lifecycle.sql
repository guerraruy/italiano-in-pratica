-- Edition-level provenance is distinct from same-edition correction lineage.
alter table public.quiz_editions
  add column copied_from_revision_id uuid references public.edition_revisions(id),
  add column lifecycle_by uuid references public.profiles(id);

create function private.guard_edition_copy_source() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' and NEW.copied_from_revision_id is distinct from OLD.copied_from_revision_id then
    raise exception 'L’origine della copia non può cambiare.' using errcode='23514';
  end if;
  if NEW.copied_from_revision_id is not null and not exists (
    select 1 from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id
    where r.id=NEW.copied_from_revision_id and r.status='published'
      and e.quiz_id=NEW.quiz_id and e.id<>NEW.id
  ) then
    raise exception 'La copia deve provenire da una versione pubblicata dello stesso test.' using errcode='23514';
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_edition_copy_source() from public,anon,authenticated,service_role;
create trigger valid_edition_copy_source before insert or update on public.quiz_editions
  for each row execute function private.guard_edition_copy_source();

create function public.manage_quiz_edition(edition_id uuid, expected_version timestamptz,
  expected_active_revision uuid, operation text, new_number integer default null, new_title text default null)
returns uuid language plpgsql security invoker set search_path='' set statement_timeout='60s' as $$
declare
  family_id uuid;
  edition public.quiz_editions;
  source public.edition_revisions;
  destination uuid;
  revision uuid;
begin
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  if operation not in ('copy','unpublish','archive') or operation is null
    or (operation='copy' and (new_number is null or new_number<=0 or new_title is null or length(btrim(new_title))=0 or length(new_title)>200))
    or (operation<>'copy' and (new_number is not null or new_title is not null)) then
    raise exception 'Richiesta non valida.' using errcode='22023';
  end if;
  -- Same parent order as import/correction/publication. Exclusive family lock
  -- serializes new-edition number allocation with imports and other copies.
  select q.id into family_id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    where e.id=edition_id for update of q;
  select * into edition from public.quiz_editions e where e.id=edition_id for update;
  if not found or expected_version is null or edition.updated_at is distinct from expected_version
    or edition.active_revision_id is distinct from expected_active_revision then
    raise exception 'La versione è cambiata. Riapri la gestione.' using errcode='P0002';
  end if;
  if operation='copy' then
    select * into source from public.edition_revisions r where r.id=edition.active_revision_id and r.status='published' for share;
    if not found then raise exception 'Nessuna revisione pubblicata da copiare.' using errcode='P0002'; end if;
    insert into public.quiz_editions(quiz_id,number,copied_from_revision_id,lifecycle_by)
      values(family_id,new_number,source.id,auth.uid()) returning id into destination;
    insert into public.edition_revisions(edition_id,number,schema_version,title,settings,filters,import_origin,import_fingerprint,edited_by)
      values(destination,1,source.schema_version,new_title,source.settings,source.filters,source.import_origin,source.import_fingerprint,auth.uid()) returning id into revision;
    insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
      select revision,question_id,position,type,prompt,metadata,options from public.revision_questions where revision_id=source.id;
    insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
      select revision,question_id,type,correct_option_id,accepted_answers,explanation from public.revision_answer_keys where revision_id=source.id;
    return revision;
  end if;
  if edition.visibility='archived' or (operation='unpublish' and edition.visibility<>'published') then
    raise exception 'La versione non è disponibile per questa operazione.' using errcode='P0002';
  end if;
  update public.quiz_editions e set visibility=case operation when 'archive' then 'archived' else 'unpublished' end,
    lifecycle_by=auth.uid(), updated_at=greatest(clock_timestamp(),edition.updated_at+interval '1 microsecond') where e.id=edition.id;
  -- Keep the active pointer, every snapshot/key and all attempt references.
  return edition.id;
end;
$$;
revoke all on function public.manage_quiz_edition(uuid,timestamptz,uuid,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.manage_quiz_edition(uuid,timestamptz,uuid,text,integer,text) to authenticated;
