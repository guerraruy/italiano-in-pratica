-- S-QS-08C: install a dormant owner-only operation, not an automatic cutover.
-- Ordinary fresh replay/legacy saves remain valid before content backfill.
-- Invocation requires a separately approved, frozen, certified environment.
set local lock_timeout='5s';
set local statement_timeout='60s';

create function private.qs_transition_history_references() returns void
language plpgsql security invoker set search_path=''
set lock_timeout='5s' set statement_timeout='60s' as $$
declare legacy_name text; legacy_count integer; replacement record;
begin
  if session_user <> pg_get_userbyid((select relowner from pg_class where oid='public.attempt_answers'::regclass))
    or current_user <> session_user then
    raise exception 'Operazione riservata al proprietario.' using errcode='42501';
  end if;
  -- Same source-before-history order as lifecycle maintenance. External freeze
  -- spans certification and this transaction; locks close the final DDL race.
  lock table public.quizzes,public.quiz_editions,public.edition_revisions,
    public.revision_questions,public.revision_answer_keys,private.revision_storage,
    private.revision_question_memberships,private.question_versions,private.question_version_keys in share mode;
  lock table public.attempts in share row exclusive mode;
  lock table public.attempt_answers in access exclusive mode;

  select count(*),min(conname::text) into legacy_count,legacy_name
    from pg_constraint where conrelid='public.attempt_answers'::regclass
      and contype='f' and confrelid='public.revision_questions'::regclass;
  if legacy_count>1 or (legacy_count=1 and not exists (
    select 1 from pg_constraint where conrelid='public.attempt_answers'::regclass and conname=legacy_name
      and convalidated and not condeferrable
      and pg_get_constraintdef(oid)='FOREIGN KEY (revision_id, question_id) REFERENCES public.revision_questions(revision_id, question_id)'
  )) then
    raise exception 'Vincolo storico inatteso.' using errcode='23514';
  end if;

  select * into replacement from pg_constraint
    where conrelid='public.attempt_answers'::regclass and conname='attempt_answers_membership_fk';
  if found and (replacement.contype<>'f' or replacement.condeferrable
    or pg_get_constraintdef(replacement.oid) is distinct from
      'FOREIGN KEY (revision_id, question_id) REFERENCES private.revision_question_memberships(revision_id, question_id)'
        || case when replacement.convalidated then '' else ' NOT VALID' end) then
    raise exception 'Vincolo sostitutivo inatteso.' using errcode='23514';
  end if;
  if legacy_count=0 and replacement.oid is null then
    raise exception 'Vincoli storici mancanti.' using errcode='23514';
  end if;

  -- Check every saved reference, including legacy source equality. This is not
  -- final all-content certification: that remains an activation prerequisite.
  if exists (
    select 1 from public.attempt_answers a
    left join public.attempts t on (t.id,t.revision_id)=(a.attempt_id,a.revision_id)
    left join public.edition_revisions r on (r.edition_id,r.id)=(t.edition_id,t.revision_id)
    left join private.revision_storage s on (s.edition_id,s.revision_id)=(t.edition_id,t.revision_id)
    left join private.revision_question_memberships m on (m.revision_id,m.question_id)=(a.revision_id,a.question_id)
    left join private.question_versions v on (v.edition_id,v.version_id,v.question_id,v.type)=(m.edition_id,m.version_id,m.question_id,m.type)
    left join private.question_version_keys k on (k.edition_id,k.version_id,k.question_id,k.type)=(v.edition_id,v.version_id,v.question_id,v.type)
    left join public.revision_questions q on (q.revision_id,q.question_id)=(a.revision_id,a.question_id)
    left join public.revision_answer_keys b on (b.revision_id,b.question_id,b.type)=(q.revision_id,q.question_id,q.type)
    where t.id is null or r.status is distinct from 'published' or s.state is distinct from 'ready'
      or s.verified_at is null or s.verified_digest is null or s.verified_count is null
      or m.edition_id is distinct from t.edition_id or v.version_id is null or k.version_id is null
      or (s.backend='legacy' and (s.verified_digest is distinct from s.source_digest
        or q.question_id is null or b.question_id is null
        or row(q.type,q.prompt,q.metadata,q.options,q.position::bigint,b.correct_option_id,b.accepted_answers,b.explanation)
          is distinct from row(v.type,v.prompt,v.metadata,v.options,m.position,k.correct_option_id,k.accepted_answers,k.explanation)))
  ) then
    raise exception 'Riferimenti storici incompleti o in conflitto.' using errcode='23514';
  end if;

  if replacement.oid is null then
    alter table public.attempt_answers add constraint attempt_answers_membership_fk
      foreign key (revision_id,question_id)
      references private.revision_question_memberships(revision_id,question_id) not valid;
  end if;
  alter table public.attempt_answers validate constraint attempt_answers_membership_fk;
  if not exists(select 1 from pg_constraint where conrelid='public.attempt_answers'::regclass
    and conname='attempt_answers_membership_fk' and convalidated) then
    raise exception 'Vincolo sostitutivo non validato.' using errcode='23514';
  end if;
  -- No CASCADE, row cleanup, grant/policy change or backend mutation.
  if legacy_count=1 then
    execute format('alter table public.attempt_answers drop constraint %I',legacy_name);
  end if;
end;
$$;
revoke all on function private.qs_transition_history_references() from public,anon,authenticated,service_role;
