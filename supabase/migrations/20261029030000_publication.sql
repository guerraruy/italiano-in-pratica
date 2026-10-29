-- Publish an already validated stored snapshot, never a client-supplied rewrite.
-- No new content, role grants, policies or revision numbers are created here.
create function public.publish_quiz_draft(revision_id uuid, expected_version timestamptz,
  expected_active_revision uuid, document jsonb)
returns void language plpgsql security invoker set search_path='' set statement_timeout='60s' as $$
declare
  revision public.edition_revisions;
  edition public.quiz_editions;
  family public.quizzes;
  stored_document jsonb;
  publication_time timestamptz;
begin
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  -- Parent identities cannot move. Lock in the same family/edition/revision
  -- order as import, serializing competing draft activations for one edition.
  select q.* into family from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    join public.edition_revisions r on r.edition_id=e.id where r.id=revision_id for share of q;
  select e.* into edition from public.quiz_editions e join public.edition_revisions r on r.edition_id=e.id
    where r.id=revision_id for update of e;
  if not found or edition.visibility='archived' or edition.active_revision_id is distinct from expected_active_revision then
    raise exception 'Versione non disponibile o modificata.' using errcode='P0002';
  end if;
  select * into revision from public.edition_revisions r where r.id=revision_id for update;
  if not found or revision.status<>'draft' or revision.updated_at is distinct from expected_version then
    raise exception 'Bozza non disponibile o modificata.' using errcode='P0002';
  end if;
  -- Child guards take this same revision lock. Comparing every stored field
  -- catches even direct content edits that did not advance updated_at.
  select jsonb_build_object('schemaVersion',revision.schema_version,
    'quiz',jsonb_strip_nulls(jsonb_build_object('slug',family.slug,'title',family.title,'description',family.description,'level',family.level)),
    'edition',jsonb_build_object('number',edition.number,'title',revision.title,'settings',revision.settings),
    'filters',revision.filters,'questions',coalesce(jsonb_agg(
      jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,'metadata',q.metadata)
      || case when q.type='multiple-choice' then jsonb_build_object('options',q.options,'correctOptionId',k.correct_option_id)
        else jsonb_build_object('acceptedAnswers',k.accepted_answers) end
      || case when k.explanation is null then '{}'::jsonb else jsonb_build_object('explanation',k.explanation) end
      order by q.position), '[]'::jsonb)) into stored_document
    from public.revision_questions q join public.revision_answer_keys k
      on k.revision_id=q.revision_id and k.question_id=q.question_id where q.revision_id=revision.id;
  if document is distinct from stored_document then
    raise exception 'Il contenuto della bozza è cambiato.' using errcode='P0002';
  end if;
  publication_time := clock_timestamp();
  -- Existing snapshot guards require nonempty questions, matching keys and
  -- shuffling, then freeze the revision and both child stores permanently.
  update public.edition_revisions r set status='published',published_at=publication_time,
    edited_by=auth.uid(),updated_at=greatest(publication_time,revision.updated_at+interval '1 microsecond') where r.id=revision.id;
  update public.quiz_editions e set active_revision_id=revision.id,visibility='published',
    updated_at=publication_time where e.id=edition.id;
  -- Any failure, including activation, rolls back both updates and audit fields.
end;
$$;
revoke all on function public.publish_quiz_draft(uuid,timestamptz,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.publish_quiz_draft(uuid,timestamptz,uuid,jsonb) to authenticated;
