-- Only the trusted server can invoke this bounded, read-only projection. No
-- service-role table grants: browser roles retain their existing RLS boundary.
create function public.get_attempt_grading_items(
  pinned_edition uuid, pinned_revision uuid, selected_questions text[]
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'questionId', q.question_id, 'type', q.type, 'options', q.options,
    'correctOptionId', k.correct_option_id, 'acceptedAnswers', k.accepted_answers,
    'explanation', k.explanation
  ) order by s.position), '[]'::jsonb)
  from unnest(selected_questions) with ordinality s(question_id, position)
  join public.edition_revisions r on r.id=pinned_revision
    and r.edition_id=pinned_edition and r.status='published'
  join public.revision_questions q on q.revision_id=r.id and q.question_id=s.question_id
  join public.revision_answer_keys k on k.revision_id=q.revision_id and k.question_id=q.question_id
  where cardinality(selected_questions) between 1 and 5000;
$$;
revoke all on function public.get_attempt_grading_items(uuid, uuid, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.get_attempt_grading_items(uuid, uuid, text[]) to service_role;
