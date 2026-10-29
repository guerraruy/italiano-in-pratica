-- A correction retains its exact published source within the same edition.
-- Existing snapshot triggers also freeze this lineage once published.
alter table public.edition_revisions add column source_revision_id uuid;
alter table public.edition_revisions add constraint correction_source_edition_fk
  foreign key (edition_id,source_revision_id) references public.edition_revisions(edition_id,id);
create unique index one_correction_draft_per_source on public.edition_revisions(source_revision_id)
  where status='draft' and source_revision_id is not null;

create function public.create_quiz_correction(source_id uuid)
returns uuid language plpgsql security invoker set search_path='' set statement_timeout='60s' as $$
declare
  family_id uuid;
  edition public.quiz_editions;
  source public.edition_revisions;
  revision uuid;
  next_number integer;
begin
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  -- Same parent lock order as import/publication. Exclusive family lock also
  -- serializes revision allocation with imports and corrections in this family.
  select q.id into family_id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    join public.edition_revisions r on r.edition_id=e.id where r.id=source_id for update of q;
  select e.* into edition from public.quiz_editions e join public.edition_revisions r on r.edition_id=e.id
    where r.id=source_id for update of e;
  if not found or edition.visibility<>'published' or edition.active_revision_id is distinct from source_id then
    raise exception 'La revisione pubblica è cambiata o non è disponibile.' using errcode='P0002';
  end if;
  select * into source from public.edition_revisions r where r.id=source_id for share;
  if not found or source.status<>'published' or exists (
    select 1 from public.edition_revisions r where r.source_revision_id=source_id and r.status='draft'
  ) then
    raise exception 'Correzione già avviata o revisione non disponibile.' using errcode='P0002';
  end if;
  select coalesce(max(number),0)+1 into next_number from public.edition_revisions where edition_id=edition.id;
  insert into public.edition_revisions(edition_id,number,schema_version,title,settings,filters,
    import_origin,import_fingerprint,edited_by,source_revision_id)
    values(edition.id,next_number,source.schema_version,source.title,source.settings,source.filters,
      source.import_origin,source.import_fingerprint,auth.uid(),source.id) returning id into revision;
  insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
    select revision,question_id,position,type,prompt,metadata,options from public.revision_questions where revision_id=source.id;
  insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
    select revision,question_id,type,correct_option_id,accepted_answers,explanation from public.revision_answer_keys where revision_id=source.id;
  return revision;
end;
$$;
revoke all on function public.create_quiz_correction(uuid) from public,anon,authenticated,service_role;
grant execute on function public.create_quiz_correction(uuid) to authenticated;
