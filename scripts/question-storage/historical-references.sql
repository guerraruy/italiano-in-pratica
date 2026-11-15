-- S-QS-04 additive operation only. Execute through historical-references.ts after
-- full independent certification + locked rechecks, never as a normal migration.
alter table public.attempt_answers add constraint attempt_answers_membership_fk
  foreign key (revision_id,question_id)
  references private.revision_question_memberships(revision_id,question_id) not valid;
