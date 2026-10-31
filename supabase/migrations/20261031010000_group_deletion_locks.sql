-- Review refinement: preserve the already-applied migration and narrow locking.
-- No row DML, policy/grant widening, FK change or trigger disabling.
-- Existing FK/trigger guards plus parent-order row locks protect the full graph.
create or replace function public.delete_quiz_group(group_id uuid, expected_fingerprint text, confirmation text) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare state jsonb; revision_ids uuid[]; previous_context text;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if group_id is null or confirmation is distinct from 'ELIMINA' or expected_fingerprint is null or expected_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Conferma non valida.' using errcode='22023';
  end if;
  -- Keep the family stable with a shared row lock (same as publication).
  -- Only the target group, its owned rows and inbound copy links are exclusive.
  -- FOR UPDATE on referenced parents conflicts with FK KEY SHARE locks, closing
  -- insertion races even for empty child sets and direct trusted table writes.
  perform q.id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    where e.id=group_id for share of q;
  perform e.id from public.quiz_editions e where e.id=group_id for update;
  perform r.id from public.edition_revisions r where r.edition_id=group_id order by r.id for update;
  select array_agg(id) into revision_ids from public.edition_revisions where edition_id=group_id;
  perform q.question_id from public.revision_questions q where q.revision_id=any(revision_ids)
    order by q.revision_id,q.question_id for update;
  perform k.question_id from public.revision_answer_keys k where k.revision_id=any(revision_ids)
    order by k.revision_id,k.question_id for update;
  perform a.id from public.attempts a where a.edition_id=group_id order by a.id for update;
  perform a.question_id from public.attempt_answers a join public.attempts t on t.id=a.attempt_id
    where t.edition_id=group_id order by a.attempt_id,a.question_id for update of a;
  perform m.edition_id from public.edition_lifecycle_metadata m
    where m.edition_id=group_id or m.copied_from_revision_id=any(revision_ids)
    order by m.edition_id for update;
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  state := private.group_deletion_state(group_id);
  if state is null or encode(sha256(convert_to(state::text,'UTF8')),'hex') is distinct from expected_fingerprint then
    raise exception 'Il gruppo è cambiato. Riapri la conferma.' using errcode='P0002';
  end if;
  previous_context := current_setting('app.deleting_group',true);
  perform set_config('app.deleting_group',group_id::text,true);
  delete from public.attempt_answers where attempt_id in (select id from public.attempts where edition_id=group_id);
  delete from public.attempts where edition_id=group_id;
  -- Copies own independent snapshots. Retain them and clear only the now
  -- unresolvable origin link; all original import provenance remains intact.
  update public.edition_lifecycle_metadata set copied_from_revision_id=null
    where edition_id<>group_id and copied_from_revision_id=any(revision_ids);
  delete from public.edition_lifecycle_metadata where edition_id=group_id;
  update public.quiz_editions set visibility='unpublished',active_revision_id=null where id=group_id;
  delete from public.revision_answer_keys where revision_id=any(revision_ids);
  delete from public.revision_questions where revision_id=any(revision_ids);
  -- One statement removes the whole same-edition correction graph; the FK is
  -- checked at statement end, with no need to mutate published lineage.
  delete from public.edition_revisions where edition_id=group_id;
  delete from public.quiz_editions where id=group_id;
  perform set_config('app.deleting_group',coalesce(previous_context,''),true);
  return group_id;
end;
$$;
revoke all on function public.delete_quiz_group(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.delete_quiz_group(uuid,text,text) to authenticated;
