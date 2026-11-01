-- Operation-specific audit stays on private revisions. No existing content DML.
alter table public.edition_revisions add column incremental_imports jsonb not null default '[]'::jsonb
  check (jsonb_typeof(incremental_imports)='array');

create function public.append_quiz_questions(group_id uuid, expected_group_version timestamptz,
  expected_active_revision uuid, target_id uuid, expected_target_version timestamptz,
  use_draft boolean, base_document jsonb, merged_document jsonb, origin text, fingerprint text)
returns uuid language plpgsql security invoker set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare
  family public.quizzes;
  edition public.quiz_editions;
  target public.edition_revisions;
  stored_document jsonb;
  draft_ids uuid[];
  destination uuid;
  existing_count integer;
  position_offset integer;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  select q.* into family from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id where e.id=group_id for update of q;
  select * into edition from public.quiz_editions e where e.id=group_id for update;
  if not found or edition.visibility='archived' or edition.updated_at is distinct from expected_group_version
    or edition.active_revision_id is distinct from expected_active_revision then
    raise exception 'Il gruppo è cambiato.' using errcode='P0002'; end if;
  select coalesce(array_agg(r.id),'{}'::uuid[]) into draft_ids from public.edition_revisions r where r.edition_id=group_id and r.status='draft';
  if use_draft is null or (use_draft and draft_ids is distinct from array[target_id])
    or (not use_draft and (cardinality(draft_ids)<>0 or edition.visibility<>'published' or target_id is distinct from edition.active_revision_id)) then
    raise exception 'Bozza non disponibile o ambigua.' using errcode='P0002'; end if;
  select * into target from public.edition_revisions r where r.id=target_id and r.edition_id=group_id for update;
  if not found or target.updated_at is distinct from expected_target_version
    or target.status is distinct from (case when use_draft then 'draft' else 'published' end) then
    raise exception 'La revisione è cambiata.' using errcode='P0002'; end if;
  select jsonb_build_object('schemaVersion',target.schema_version,
    'quiz',jsonb_strip_nulls(jsonb_build_object('slug',family.slug,'title',family.title,'description',family.description,'level',family.level)),
    'edition',jsonb_build_object('number',edition.number,'title',target.title,'settings',target.settings),
    'filters',target.filters,'questions',coalesce(jsonb_agg(
      jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,'metadata',q.metadata)
      || case when q.type='multiple-choice' then jsonb_build_object('options',q.options,'correctOptionId',k.correct_option_id)
         else jsonb_build_object('acceptedAnswers',k.accepted_answers) end
      || case when k.explanation is null then '{}'::jsonb else jsonb_build_object('explanation',k.explanation) end order by q.position),'[]'::jsonb))
    into stored_document from public.revision_questions q join public.revision_answer_keys k
    on k.revision_id=q.revision_id and k.question_id=q.question_id where q.revision_id=target.id;
  if stored_document is distinct from base_document then raise exception 'Il contenuto è cambiato.' using errcode='P0002'; end if;
  existing_count := jsonb_array_length(stored_document->'questions');
  if (merged_document - array['filters','questions']) is distinct from (base_document - array['filters','questions'])
    or jsonb_typeof(merged_document->'questions') is distinct from 'array'
    or jsonb_typeof(merged_document->'filters') is distinct from 'array'
    or origin is null or origin not in ('paste','file') or fingerprint is null or fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Importazione non valida.' using errcode='P0003'; end if;
  if jsonb_array_length(merged_document->'questions') not between existing_count+1 and 5000
    or exists (select 1 from jsonb_array_elements(base_document->'questions') with ordinality as old(q,n)
      where q is distinct from merged_document->'questions'->(n::integer-1))
    or exists (select 1 from jsonb_array_elements(merged_document->'questions') as item(q)
      where private.question_primary_category(q->'metadata') is distinct from family.primary_category)
    or exists (select 1 from jsonb_array_elements(merged_document->'questions') as item(q) group by q->>'id' having count(*)>1) then
    raise exception 'Le domande esistenti devono restare invariate e gli ID univoci.' using errcode='P0003'; end if;
  -- Existing dimensions/labels/values cannot be removed by a direct RPC caller.
  if exists (select 1 from jsonb_array_elements(base_document->'filters') as old(f)
    where not exists (select 1 from jsonb_array_elements(merged_document->'filters') as new(g)
      where g->>'key'=f->>'key' and g->>'label'=f->>'label' and (g->'values') @> (f->'values'))) then
    raise exception 'I filtri esistenti devono essere conservati.' using errcode='P0003'; end if;
  if use_draft then destination := target.id;
  else destination := public.create_quiz_correction(target.id); end if;
  select coalesce(max(q.position),-1)+1 into position_offset from public.revision_questions q where q.revision_id=destination;
  -- Insert only the suffix: existing questions and protected keys are never rewritten.
  insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
    select destination,q->>'id',position_offset+(n-existing_count-1)::integer,q->>'type',q->>'prompt',q->'metadata',q->'options'
    from jsonb_array_elements(merged_document->'questions') with ordinality as items(q,n) where n>existing_count;
  insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
    select destination,q->>'id',q->>'type',q->>'correctOptionId',
      case when q->>'type'='text-input' then array(select jsonb_array_elements_text(q->'acceptedAnswers')) end,q->>'explanation'
    from jsonb_array_elements(merged_document->'questions') with ordinality as items(q,n) where n>existing_count;
  update public.edition_revisions r set filters=merged_document->'filters', edited_by=auth.uid(),
    updated_at=greatest(clock_timestamp(),r.updated_at+interval '1 microsecond'),
    incremental_imports=r.incremental_imports || jsonb_build_array(jsonb_build_object('origin',origin,'fingerprint',fingerprint,
      'count',jsonb_array_length(merged_document->'questions')-existing_count,'actor',auth.uid(),'at',clock_timestamp()))
    where r.id=destination;
  return destination;
end;
$$;
revoke all on function public.append_quiz_questions(uuid,timestamptz,uuid,uuid,timestamptz,boolean,jsonb,jsonb,text,text) from public,anon,authenticated,service_role;
grant execute on function public.append_quiz_questions(uuid,timestamptz,uuid,uuid,timestamptz,boolean,jsonb,jsonb,text,text) to authenticated;
