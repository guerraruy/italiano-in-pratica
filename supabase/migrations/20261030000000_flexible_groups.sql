-- Post-M3 flexible groups: no snapshot updates, new tables or privilege changes.
-- Refuse taxonomy collisions instead of reclassifying historical generic groups.
do $$
begin
  if exists (select 1 from public.quizzes where primary_category in (
    'grammar:reflexive-unstressed','grammar:reflexive-stressed','grammar:ne','grammar:reflexive-ne'
  )) then
    raise exception 'Categorie già utilizzate: occorre una decisione esplicita prima della migrazione.';
  end if;
end;
$$;

alter table public.edition_revisions drop constraint edition_revisions_settings_check;
alter table public.edition_revisions add constraint edition_revisions_settings_check check (
  jsonb_typeof(settings) = 'object' and
  settings ?& array['shuffleQuestions','shuffleOptions','correctionMode'] and
  jsonb_typeof(settings->'shuffleQuestions') = 'boolean' and
  jsonb_typeof(settings->'shuffleOptions') = 'boolean' and
  settings->>'correctionMode' = 'after-submit' and
  settings - array['shuffleQuestions','shuffleOptions','correctionMode','questionSelection'] = '{}' and
  (not (settings ? 'questionSelection') or
    (jsonb_typeof(settings->'questionSelection') = 'string' and settings->>'questionSelection' in ('one-per-slot','all-questions')))
);

create or replace function private.question_primary_category(metadata jsonb) returns text
language sql immutable set search_path='' as $$
  select case
    when metadata ?| array['verb','tense','person'] then
      case when jsonb_typeof(metadata->'verb')='string' and length(btrim(metadata->>'verb'))>0
        and jsonb_typeof(metadata->'tense')='string' and length(btrim(metadata->>'tense'))>0
        and metadata->>'person' in ('io','tu','lui/lei','noi','voi','loro')
        and not (metadata ? 'pronounVariant')
        and coalesce(metadata->>'category','') not in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed','reflexive-unstressed','reflexive-stressed','ne','reflexive-ne')
      then 'conjugation' end
    when metadata->>'category' in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') then
      case when metadata->>'pronounVariant' in ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine') then 'pronouns' end
    when metadata->>'category' = 'ne' then
      case when not (metadata ? 'pronounVariant') then 'pronouns' end
    when metadata->>'category' in ('reflexive-unstressed','reflexive-stressed','reflexive-ne') then
      case when not (metadata ? 'pronounVariant') or metadata->>'pronounVariant' in
        ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine','loro') then 'pronouns' end
    when jsonb_typeof(metadata->'category')='string' and length(btrim(metadata->>'category'))>0
      and not (metadata ? 'pronounVariant') then 'grammar:'||(metadata->>'category')
  end;
$$;

-- Atomic draft replacement, using the exact database timestamp as an optimistic
-- concurrency token. Existing RLS, category and immutable snapshot guards apply.
create or replace function public.save_quiz_draft(revision_id uuid, expected_version timestamptz, document jsonb)
returns void language plpgsql security invoker set search_path='' set statement_timeout='60s' as $$
declare
  revision public.edition_revisions;
  edition public.quiz_editions;
  family public.quizzes;
begin
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  select * into revision from public.edition_revisions r where r.id=revision_id for update;
  if not found or revision.status <> 'draft' or revision.updated_at is distinct from expected_version then
    raise exception 'Bozza non disponibile o modificata.' using errcode='P0002';
  end if;
  select * into edition from public.quiz_editions e where e.id=revision.edition_id;
  select * into family from public.quizzes q where q.id=edition.quiz_id;
  if document->>'schemaVersion' is distinct from '1'
    or document->'quiz' is distinct from jsonb_strip_nulls(jsonb_build_object('slug',family.slug,'title',family.title,'description',family.description,'level',family.level))
    or document->'edition' is distinct from jsonb_build_object('number',edition.number,'title',revision.title,'settings',document->'edition'->'settings')
    or ((document->'edition'->'settings') - 'questionSelection') is distinct from (revision.settings - 'questionSelection')
    or jsonb_typeof(document->'filters') is distinct from 'array'
    or jsonb_typeof(document->'questions') is distinct from 'array' then
    raise exception 'Identità della bozza non valida.' using errcode='P0003';
  end if;
  if jsonb_array_length(document->'questions') not between 1 and 5000 or exists (
    select 1 from jsonb_array_elements(document->'questions') as items(q)
    where private.question_primary_category(q->'metadata') is distinct from family.primary_category
  ) then raise exception 'Categoria della bozza non valida.' using errcode='P0003'; end if;
  -- Keys cascade; any insertion failure rolls back deletions and metadata too.
  delete from public.revision_questions q where q.revision_id=revision.id;
  insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
    select revision.id,q->>'id',(position-1)::integer,q->>'type',q->>'prompt',q->'metadata',q->'options'
    from jsonb_array_elements(document->'questions') with ordinality as items(q,position);
  insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
    select revision.id,q->>'id',q->>'type',q->>'correctOptionId',
      case when q->>'type'='text-input' then array(select jsonb_array_elements_text(q->'acceptedAnswers')) end,
      q->>'explanation' from jsonb_array_elements(document->'questions') as items(q);
  update public.edition_revisions r set filters=document->'filters',settings=document->'edition'->'settings',edited_by=auth.uid(),
    updated_at=greatest(clock_timestamp(),revision.updated_at+interval '1 microsecond') where r.id=revision.id;
  -- Original import origin/fingerprint remain provenance of the imported input.
end;
$$;
revoke all on function public.save_quiz_draft(uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_quiz_draft(uuid,timestamptz,jsonb) to authenticated;
