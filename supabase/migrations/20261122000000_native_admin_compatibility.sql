-- Native activation compatibility. No activation, content conversion or population.
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Authenticated clients can inspect authorized content, but all revision writes
-- now require the existing owner-composed, live-admin native transport.
create policy qs_native_insert on public.edition_revisions as restrictive for insert to authenticated with check (false);
create policy qs_native_update on public.edition_revisions as restrictive for update to authenticated using (false) with check (false);
create policy qs_native_delete on public.edition_revisions as restrictive for delete to authenticated using (false);
create policy qs_native_insert on public.revision_questions as restrictive for insert to authenticated with check (false);
create policy qs_native_update on public.revision_questions as restrictive for update to authenticated using (false) with check (false);
create policy qs_native_delete on public.revision_questions as restrictive for delete to authenticated using (false);
create policy qs_native_insert on public.revision_answer_keys as restrictive for insert to authenticated with check (false);
create policy qs_native_update on public.revision_answer_keys as restrictive for update to authenticated using (false) with check (false);
create policy qs_native_delete on public.revision_answer_keys as restrictive for delete to authenticated using (false);
create policy qs_native_insert on public.quizzes as restrictive for insert to authenticated with check (false);
create policy qs_native_insert on public.quiz_editions as restrictive for insert to authenticated with check (false);

-- Retire every installed overload, including defaults/PUBLIC inheritance. The
-- lifecycle RPC remains available for its safe visibility operations; its legacy
-- copy INSERT is independently fenced by RLS above.
do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
 and proname in ('import_quiz_draft','create_quiz_correction','publish_quiz_draft','save_quiz_draft','append_quiz_questions') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $$;

-- Sole exception to backend identity immutability: explicitly adopt a certified,
-- unpublished legacy draft under the same locks, preserving its memberships.
-- The intent is owner-only and transaction-bound, never a caller GUC.
create table private.qs_draft_adoptions (
 transaction_id xid8 not null, revision_id uuid not null,
 primary key(transaction_id,revision_id)
);
alter table private.qs_draft_adoptions enable row level security;
revoke all on private.qs_draft_adoptions from public,anon,authenticated,service_role;
create or replace function private.qs_registry_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; fingerprint bytea; total bigint;
begin
 if TG_OP='DELETE' and private.qs_deleting(OLD.edition_id) then return OLD; end if;
 if TG_OP='UPDATE' and OLD.source_revision_id is not null and NEW.source_revision_id is null
 and to_jsonb(NEW)-'source_revision_id'=to_jsonb(OLD)-'source_revision_id'
 and private.qs_detaching(OLD.source_revision_id,OLD.revision_id) then return NEW; end if;
 if TG_OP='UPDATE' and NEW.generation is distinct from OLD.generation then perform private.qs_assert_source_idle(OLD.revision_id); end if;
 target:=case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end;
 perform private.qs_lock_revision(target);
 if TG_OP<>'INSERT' then
  if TG_OP='DELETE' and exists(select 1 from public.edition_revisions where id=target and status='published') then
   raise exception 'Registro pubblicato immutabile.' using errcode='23514'; end if;
  if TG_OP='UPDATE' then
   if row(NEW.revision_id,NEW.edition_id) is distinct from row(OLD.revision_id,OLD.edition_id) or NEW.generation<OLD.generation
    or (NEW.backend is distinct from OLD.backend and not (
      OLD.backend='legacy' and NEW.backend='versions' and NEW.state='copying'
      and exists(select 1 from private.qs_draft_adoptions where transaction_id=pg_current_xact_id() and revision_id=target)
      and exists(select 1 from public.edition_revisions where id=target and status='draft')
      and exists(select 1 from private.draft_copy_jobs where revision_id=target and state='complete' and actor_id=auth.uid()))) then
    raise exception 'Identità, backend o generazione non modificabili.' using errcode='23514'; end if;
   if OLD.state='copying' and OLD.source_revision_id is not null and NEW.source_revision_id is null then
    raise exception 'Annulla prima la copia in corso.' using errcode='23514'; end if;
  end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if;
 if NEW.state='ready' and NEW.backend='legacy' then
  if TG_OP<>'UPDATE' or to_regprocedure('private.qs_bf_owner()') is null then
   raise exception 'Attestazione di parità non autorizzata.' using errcode='42501'; end if;
  if not private.qs_bf_owner() then raise exception 'Attestazione non autorizzata.' using errcode='42501'; end if;
  fingerprint:=private.qs_bf_digest(target); total:=private.qs_bf_assert_equal(target);
  if NEW.source_digest is distinct from fingerprint or NEW.verified_digest is distinct from fingerprint or NEW.verified_count is distinct from total or NEW.verified_at is null then
   raise exception 'Attestazione di parità non valida.' using errcode='23514'; end if;
 elsif NEW.state='ready' and NEW.backend='versions' then
  if not exists(select 1 from private.revision_validation v join private.revision_summaries m using(revision_id,generation,rule_version)
   where v.revision_id=target and v.generation=NEW.generation and v.rule_version='question-storage-v1'
   and v.status='complete' and m.complete and v.rolling_digest=m.content_digest
   and m.content_digest=NEW.verified_digest and m.question_count=NEW.verified_count and v.checked_count=NEW.verified_count) then
   raise exception 'Certificazione completa richiesta.' using errcode='23514'; end if;
 end if;
 if NEW.backend='versions' and exists(select 1 from public.edition_revisions where id=target and (filters<>'[]'::jsonb or
  (status='published' and not exists(select 1 from private.publication_receipts where revision_id=target and generation=NEW.generation)))) then
  raise exception 'Revisione non certificata.' using errcode='23514'; end if;
 return NEW;
end $$;


-- One small service-only bridge adds initialization/adoption without changing the
-- existing finite native operation transport. Actor claims are restored on all exits.
create function public.qs_admin_initialize(actor_id uuid, operation text, input jsonb) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare
 old_claims text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_role text:=current_setting('request.jwt.claim.role',true);
 actor uuid; family public.quizzes; edition public.quiz_editions; revision public.edition_revisions;
 storage private.revision_storage; document jsonb; subject text; target uuid; op uuid;
 fingerprint text; origin text; action text; n integer; result jsonb; generation bigint;
begin
 if current_setting('role',true) is distinct from 'service_role' or auth.role() is distinct from 'service_role' or actor_id is null then
  raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
 if not exists(select 1 from private.admin_transport_gate where singleton and enabled) then
  raise exception 'Gestione del nuovo archivio non ancora abilitata.' using errcode='55000'; end if;
 if jsonb_typeof(input) is distinct from 'object' or operation is null or operation not in ('import','adopt')
 or octet_length(private.qs_canonical(input))>2097152 then
  raise exception 'Richiesta non valida.' using errcode='22023'; end if;
 perform set_config('request.jwt.claim.sub',actor_id::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated')::text,true);
 actor:=private.qs_admin();
 if operation='adopt' then
  if input-array['revisionId','generation','activeRevisionId','operationId']<>'{}' or not input ?& array['revisionId','generation','activeRevisionId','operationId']
  or octet_length(input::text)>16384 then raise exception 'Richiesta non valida.' using errcode='22023'; end if;
  target:=(input->>'revisionId')::uuid;op:=(input->>'operationId')::uuid;
  if target is null or op is null then raise exception 'Richiesta non valida.' using errcode='22023'; end if;
  perform private.qs_lock_revision(target);actor:=private.qs_admin();
  select * into revision from public.edition_revisions where id=target;
  select * into edition from public.quiz_editions where id=revision.edition_id;
  select * into storage from private.revision_storage where revision_id=target for update;
  if storage.backend='versions' and exists(select 1 from private.draft_copy_jobs j where j.revision_id=target and j.operation_id=op and j.actor_id=actor) then
   if not exists(select 1 from private.draft_copy_jobs where revision_id=target and request_hash=private.qs_hash(private.qs_canonical(input))) then
    raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
   result:=jsonb_build_object('revisionId',target,'generation',storage.generation,'replayed',true);
  else
   if revision.status is distinct from 'draft' or edition.visibility='archived'
    or edition.active_revision_id is distinct from (input->>'activeRevisionId')::uuid
    or storage.backend is distinct from 'legacy' or storage.state is distinct from 'ready'
    or storage.generation is distinct from (input->>'generation')::bigint
    or storage.verified_digest is null or storage.verified_digest is distinct from storage.source_digest
    or storage.verified_count is distinct from (select count(*) from private.revision_question_memberships where revision_id=target)
    or (select count(*) from public.edition_revisions where edition_id=edition.id and status='draft')<>1 then
    raise exception 'Bozza modificata o non certificata.' using errcode='40001'; end if;
   perform private.qs_assert_source_idle(target);
   -- A legacy draft may have changed since the installation certificate. Reuse
   -- the installed read-only equality check; never adopt stale companion content.
   if to_regprocedure('private.qs_bf_digest(uuid)') is null then
    raise exception 'Verifica della bozza non disponibile.' using errcode='55000'; end if;
   if storage.source_digest is distinct from private.qs_bf_digest(target) then
    raise exception 'Bozza modificata dopo la certificazione.' using errcode='40001'; end if;
   insert into private.qs_draft_adoptions values(pg_current_xact_id(),target);
   insert into private.draft_copy_jobs(revision_id,edition_id,operation_id,actor_id,request_hash,source_count,expected_active_revision,state,phase,completed_at)
    values(target,edition.id,op,actor,private.qs_hash(private.qs_canonical(input)),storage.verified_count,edition.active_revision_id,'complete','complete',now());
   -- Definitions/values already exist in the independently certified companions.
   -- Invalidation forces a new native certificate before any publication.
   update public.edition_revisions set filters='[]',edited_by=actor,updated_at=clock_timestamp() where id=target;
   update private.revision_storage set backend='versions',state='copying',fork_operation_id=op,fork_request_hash=private.qs_hash(private.qs_canonical(input)),verified_digest=null,verified_count=null,verified_at=null where revision_id=target returning revision_storage.generation into generation;
   update private.draft_copy_jobs set target_generation=generation where revision_id=target;
   delete from private.qs_draft_adoptions where transaction_id=pg_current_xact_id() and revision_id=target;
   result:=jsonb_build_object('revisionId',target,'generation',generation,'replayed',false);
  end if;
 else
  if input-array['document','action','origin','fingerprint']<>'{}' or not input ?& array['document','action','origin','fingerprint'] then
   raise exception 'Richiesta non valida.' using errcode='22023'; end if;
  document:=input->'document';action:=input->>'action';origin:=input->>'origin';fingerprint:=input->>'fingerprint';
  if action is null or action not in ('new-edition','draft-revision') or origin is null or origin not in ('file','paste')
   or fingerprint is null or fingerprint !~ '^[a-f0-9]{64}$' or document->>'schemaVersion' is distinct from '1'
   or jsonb_typeof(document->'questions') is distinct from 'array' or jsonb_typeof(document->'filters') is distinct from 'array' then
   raise exception 'Importazione non valida.' using errcode='22023'; end if;
  if jsonb_array_length(document->'questions') not between 1 and 5000 then raise exception 'Lotto troppo grande.' using errcode='22023'; end if;
  select min(private.question_primary_category(coalesce(q->'metadata','{}'))) into subject from jsonb_array_elements(document->'questions') q;
  if subject is null or exists(select 1 from jsonb_array_elements(document->'questions') q where private.question_primary_category(coalesce(q->'metadata','{}')) is distinct from subject) then
   raise exception 'Argomento non valido.' using errcode='23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended(document->'quiz'->>'slug',0));
  select * into family from public.quizzes where slug=document->'quiz'->>'slug' for update;
  actor:=private.qs_admin();
  if not found then
   if action<>'new-edition' then raise exception 'Gruppo inesistente.' using errcode='P0002'; end if;
   insert into public.quizzes(slug,title,description,level,primary_category) values(document->'quiz'->>'slug',document->'quiz'->>'title',document->'quiz'->>'description',document->'quiz'->>'level',subject) returning * into family;
  elsif family.primary_category is distinct from subject or family.title is distinct from document->'quiz'->>'title'
   or family.description is distinct from document->'quiz'->>'description' or family.level is distinct from document->'quiz'->>'level' then
   raise exception 'Metadati del test diversi.' using errcode='P0003'; end if;
  select * into edition from public.quiz_editions where quiz_id=family.id and number=(document->'edition'->>'number')::integer for update;
  if action='new-edition' then
   if found then raise exception 'Gruppo già esistente.' using errcode='23505'; end if;
   insert into public.quiz_editions(quiz_id,number) values(family.id,(document->'edition'->>'number')::integer) returning * into edition;
  elsif not found then raise exception 'Gruppo inesistente.' using errcode='P0002'; end if;
  if edition.visibility='archived' or exists(select 1 from public.edition_revisions where edition_id=edition.id and status='draft') then
   raise exception 'Apri la bozza esistente per modificarla o aggiungere domande.' using errcode='40001'; end if;
  select coalesce(max(number),0)+1 into n from public.edition_revisions where edition_id=edition.id;
  op:=gen_random_uuid();
  insert into public.edition_revisions(edition_id,number,title,settings,filters,import_origin,import_fingerprint,edited_by,source_revision_id)
   values(edition.id,n,document->'edition'->>'title',document->'edition'->'settings','[]',origin,fingerprint,actor,edition.active_revision_id) returning id into target;
  insert into private.revision_storage(revision_id,edition_id,backend,state,fork_operation_id,fork_request_hash)
   values(target,edition.id,'versions','copying',op,private.qs_hash(private.qs_canonical(input)));
  insert into private.draft_copy_jobs(revision_id,edition_id,operation_id,actor_id,request_hash,source_count,expected_active_revision,state,phase,completed_at)
   values(target,edition.id,op,actor,private.qs_hash(private.qs_canonical(input)),0,edition.active_revision_id,'complete','complete',now());
  result:=private.qs_import_apply(jsonb_build_object('revisionId',target,'groupId',edition.id,'generation',0,'activeRevisionId',edition.active_revision_id,
   'operationId',gen_random_uuid(),'action','append','origin',origin,'rawSha256',fingerprint,'questions',document->'questions','filters',document->'filters'));
 end if;
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 perform set_config('request.jwt.claim.role',coalesce(old_role,''),true);
 return result;
exception when others then
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 perform set_config('request.jwt.claim.role',coalesce(old_role,''),true);
 raise;
end $$;
alter function public.qs_admin_initialize(uuid,text,jsonb) owner to postgres;
revoke all on function public.qs_admin_initialize(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_admin_initialize(uuid,text,jsonb) to service_role;
-- Legacy certified publications also use the paged native administration UI.
-- Report their certified companion count without reconstructing the bank.
create or replace function public.qs_admin_context(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare result jsonb;
begin
  perform private.qs_admin();
  select jsonb_build_object('revisionId',r.id,'groupId',e.id,'activeRevisionId',e.active_revision_id,
    'backend',coalesce(s.backend,'legacy'),'generation',s.generation,'title',r.title,'status',r.status,
    'settings',r.settings,'number',e.number,'quiz',jsonb_strip_nulls(jsonb_build_object('slug',q.slug,'title',q.title,'description',q.description,'level',q.level)),
    'copyState',j.state,'step',j.step,'processed',j.processed,'total',j.source_count,
    'operationId',case when j.actor_id=auth.uid() then j.operation_id end,
    'questionCount',case when s.revision_id is not null then (select count(*) from private.revision_question_memberships where revision_id=r.id) end)
    into result from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
    left join private.revision_storage s on s.revision_id=r.id left join private.draft_copy_jobs j on j.revision_id=r.id where r.id=target;
  if result is null then raise exception 'Revisione non disponibile.' using errcode='P0002'; end if;
  if octet_length(result::text)>131072 then raise exception 'Intestazione troppo grande.' using errcode='54000'; end if;
  return result;
end;
$$;
notify pgrst,'reload schema';
