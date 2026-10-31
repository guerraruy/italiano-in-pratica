-- No application data is modified by this migration.
-- Context is effective only inside owner-executed code; client SET cannot
-- impersonate current_user. No trigger disabling or integrity relaxation.
create or replace function public.guard_revision_content() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid;
begin
  if TG_OP='DELETE' and current_user='postgres' and exists (select 1 from public.edition_revisions r where r.id=OLD.revision_id and r.edition_id::text=current_setting('app.deleting_group',true)) then return OLD; end if;
  for target in
    select distinct id from unnest(array[
      case when TG_OP <> 'INSERT' then OLD.revision_id end,
      case when TG_OP <> 'DELETE' then NEW.revision_id end
    ]) as ids(id) where id is not null order by id
  loop
    perform 1 from public.edition_revisions where id = target and status = 'published' for update;
    if found then raise exception 'Published revision content is immutable' using errcode = '23514'; end if;
    perform 1 from public.edition_revisions where id = target for update;
    -- Check again after waiting for a concurrent publisher's row lock.
    if exists (select 1 from public.edition_revisions where id = target and status = 'published') then
      raise exception 'Published revision content is immutable' using errcode = '23514';
    end if;
  end loop;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create or replace function public.guard_revision_snapshot() returns trigger
language plpgsql set search_path = '' as $$
begin
  if TG_OP='DELETE' and current_user='postgres' and OLD.edition_id::text=current_setting('app.deleting_group',true) then return OLD; end if;
  if TG_OP <> 'INSERT' and OLD.status = 'published' then
    raise exception 'Published revision snapshot is immutable' using errcode = '23514';
  end if;
  if TG_OP = 'INSERT' and NEW.status = 'published' then
    raise exception 'Create a draft before publishing' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and NEW.status = 'published' then
    if not exists (select 1 from public.revision_questions where revision_id = NEW.id) or exists (
      select 1 from public.revision_questions q left join public.revision_answer_keys k
        on k.revision_id = q.revision_id and k.question_id = q.question_id
      where q.revision_id = NEW.id and (k.question_id is null or
        (q.type = 'multiple-choice' and not exists (
          select 1 from jsonb_array_elements(q.options) o where o->>'id' = k.correct_option_id
        )))
    ) then
      raise exception 'Publication requires questions and matching answer keys' using errcode = '23514';
    end if;
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create or replace function private.guard_edition_copy_source() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' and current_user='postgres'
    and NEW.edition_id=OLD.edition_id and NEW.lifecycle_by=OLD.lifecycle_by
    and NEW.copied_from_revision_id is null and exists (
      select 1 from public.edition_revisions r where r.id=OLD.copied_from_revision_id
        and r.edition_id::text=current_setting('app.deleting_group',true)
    ) then return NEW; end if;
  if TG_OP='UPDATE' and NEW.edition_id is distinct from OLD.edition_id then
    raise exception 'La versione di origine non può cambiare.' using errcode='23514';
  end if;
  if TG_OP='UPDATE' and NEW.copied_from_revision_id is distinct from OLD.copied_from_revision_id then
    raise exception 'L’origine della copia non può cambiare.' using errcode='23514';
  end if;
  if NEW.copied_from_revision_id is not null and not exists (
    select 1 from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id
    where r.id=NEW.copied_from_revision_id and r.status='published'
      and e.quiz_id=(select quiz_id from public.quiz_editions where id=NEW.edition_id) and e.id<>NEW.edition_id
  ) then
    raise exception 'La copia deve provenire da una versione pubblicata dello stesso test.' using errcode='23514';
  end if;
  return NEW;
end;
$$;

-- One snapshot includes ALL owned records and inbound copy references. Only its
-- digest and aggregate counts leave the database, never learner rows or keys.
create function private.group_deletion_state(group_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'group',to_jsonb(e),'family',to_jsonb(q),
    'revisions',coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from public.edition_revisions r where r.edition_id=e.id),'[]'),
    'questions',coalesce((select jsonb_agg(to_jsonb(c) order by c.revision_id,c.question_id) from public.revision_questions c join public.edition_revisions r on r.id=c.revision_id where r.edition_id=e.id),'[]'),
    'keys',coalesce((select jsonb_agg(to_jsonb(k) order by k.revision_id,k.question_id) from public.revision_answer_keys k join public.edition_revisions r on r.id=k.revision_id where r.edition_id=e.id),'[]'),
    'attempts',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from public.attempts a where a.edition_id=e.id),'[]'),
    'answers',coalesce((select jsonb_agg(to_jsonb(a) order by a.attempt_id,a.question_id) from public.attempt_answers a join public.attempts t on t.id=a.attempt_id where t.edition_id=e.id),'[]'),
    'metadata',coalesce((select jsonb_agg(to_jsonb(m) order by m.edition_id) from public.edition_lifecycle_metadata m where m.edition_id=e.id or m.copied_from_revision_id in (select r.id from public.edition_revisions r where r.edition_id=e.id)),'[]')
  ) from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where e.id=group_id;
$$;
revoke all on function private.group_deletion_state(uuid) from public,anon,authenticated,service_role;

create function public.preview_quiz_group_deletion(group_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare state jsonb; selected_revision text;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  state := private.group_deletion_state(group_id);
  if state is null then raise exception 'Gruppo non disponibile.' using errcode='P0002'; end if;
  selected_revision := coalesce(state->'group'->>'active_revision_id',
    (select r->>'id' from jsonb_array_elements(state->'revisions') r order by (r->>'number')::integer desc limit 1));
  return jsonb_build_object(
    'id',group_id,'number',(state->'group'->>'number')::integer,
    'displayName',state->'group'->'display_name','quizTitle',state->'family'->>'title',
    'title',(select r->>'title' from jsonb_array_elements(state->'revisions') r where r->>'id'=selected_revision),
    'slug',state->'family'->>'slug','category',state->'family'->>'primary_category',
    'published',state->'group'->>'visibility'='published',
    'revisionCount',jsonb_array_length(state->'revisions'),
    'questionRecords',jsonb_array_length(state->'questions'),
    'currentQuestions',(select count(*) from jsonb_array_elements(state->'questions') c where c->>'revision_id'=selected_revision),
    'attemptCount',jsonb_array_length(state->'attempts'),'answerCount',jsonb_array_length(state->'answers'),
    'copyCount',(select count(*) from jsonb_array_elements(state->'metadata') m where m->>'edition_id'<>group_id::text),
    'fingerprint',encode(sha256(convert_to(state::text,'UTF8')),'hex')
  );
end;
$$;
revoke all on function public.preview_quiz_group_deletion(uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_quiz_group_deletion(uuid) to authenticated;

create function public.delete_quiz_group(group_id uuid, expected_fingerprint text, confirmation text) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare state jsonb; revision_ids uuid[]; previous_context text;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if group_id is null or confirmation is distinct from 'ELIMINA' or expected_fingerprint is null or expected_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Conferma non valida.' using errcode='22023';
  end if;
  -- Match parent order. Table write locks also cover direct trusted writes and
  -- future history writers, including empty dependency sets. Reads are allowed.
  -- Timeout/deadlock aborts the entire operation; the admin can reopen preview.
  lock table public.quizzes, public.quiz_editions, public.edition_revisions,
    public.revision_questions, public.revision_answer_keys, public.attempts,
    public.attempt_answers, public.edition_lifecycle_metadata in share row exclusive mode;
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  state := private.group_deletion_state(group_id);
  if state is null or encode(sha256(convert_to(state::text,'UTF8')),'hex') is distinct from expected_fingerprint then
    raise exception 'Il gruppo è cambiato. Riapri la conferma.' using errcode='P0002';
  end if;
  select array_agg(id) into revision_ids from public.edition_revisions where edition_id=group_id;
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
