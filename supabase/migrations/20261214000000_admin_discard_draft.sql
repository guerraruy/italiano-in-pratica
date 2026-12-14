-- Discard is a revision-scoped operation. Group deletion authority is never set.
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Keep provenance, but no questions, keys or learner data. Like the original
-- records, these follow group deletion and null actor references on erasure.
create table private.discarded_drafts (
 revision_id uuid primary key,
 edition_id uuid not null references public.quiz_editions(id) on delete cascade,
 publication_id uuid not null,
 revision_number integer not null,
 actor_id uuid references public.profiles(id) on delete set null,
 edited_by uuid references public.profiles(id) on delete set null,
 discarded_at timestamptz not null default clock_timestamp(),
 transaction_id xid8 not null default pg_current_xact_id(),
 import_origin text, import_fingerprint text, incremental_imports jsonb,
 version_hash text not null
);
create index discarded_drafts_group on private.discarded_drafts(edition_id);
create table private.discarded_operations (
 revision_id uuid not null references private.discarded_drafts on delete cascade,
 edition_id uuid not null, operation_id uuid not null,
 actor_id uuid references public.profiles(id) on delete set null,
 kind text not null, receipt jsonb not null,
 primary key(edition_id,operation_id,kind)
);
alter table private.discarded_drafts enable row level security;
alter table private.discarded_operations enable row level security;
revoke all on private.discarded_drafts,private.discarded_operations from public,anon,authenticated,service_role;

-- A completed fork may otherwise be retried after its job disappears. The
-- caller holds the same group lock as discard. A conflict rolls back the
-- entire fork or batch, even when a new draft now has the same number.
create function private.qs_reject_discarded_operation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.discarded_operations
           where edition_id=new.edition_id and operation_id=new.operation_id) then
  raise exception 'La bozza è stata scartata.' using errcode='40001';
 end if;
 return new;
end $$;
revoke all on function private.qs_reject_discarded_operation() from public,anon,authenticated,service_role;
create trigger qs_discarded_job before insert on private.draft_copy_jobs
 for each row execute function private.qs_reject_discarded_operation();
create trigger qs_discarded_batch before insert on private.import_batches
 for each row execute function private.qs_reject_discarded_operation();

-- Exact receipt lookup remains read-only after disposal. The returned UUID
-- identifies the original draft forever, never a later working revision.
create or replace function public.qs_batch_receipt(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare actor uuid; receipt private.import_batches;
begin
  actor:=private.qs_admin();
  if octet_length(private.qs_canonical(input))>2097152 then raise exception 'Lotto troppo grande.' using errcode='22023'; end if;
  select * into receipt from private.import_batches where edition_id=(input->>'groupId')::uuid and operation_id=(input->>'operationId')::uuid;
  if not found then
    select (jsonb_populate_record(null::private.import_batches,
      o.receipt||jsonb_build_object('actor_id',o.actor_id))).* into receipt
    from private.discarded_operations o where o.edition_id=(input->>'groupId')::uuid
      and o.operation_id=(input->>'operationId')::uuid and o.kind='batch';
    if not found then return null; end if;
  end if;
  if receipt.actor_id is distinct from actor or receipt.request_sha256 is distinct from private.qs_hash(private.qs_canonical(input)) then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('revisionId',receipt.revision_id,'generation',receipt.result_generation,'inserted',receipt.inserted_count,'replayed',true);
end;
$$;

-- Existing revision-scoped guards accept only the exact, still unpublished
-- row in the audit writer's transaction. No authority over physical versions.
create or replace function private.qs_deleting_revision(target uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select exists(select 1 from public.edition_revisions r where r.id=target and
  (private.qs_deleting(r.edition_id) or (r.status='draft' and private.is_admin() and exists(
   select 1 from private.discarded_drafts d where d.transaction_id=pg_current_xact_id()
    and d.revision_id=r.id and d.edition_id=r.edition_id and d.actor_id=auth.uid()))));
$$;
create or replace function private.qs_copy_identity_guard() returns trigger
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
begin
 if TG_OP='DELETE' then
  if private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
  raise exception 'Registro della copia non eliminabile.' using errcode='23514';
 end if;
 if TG_OP='UPDATE' then
  if OLD.source_revision_id is not null and NEW.source_revision_id is null
   and to_jsonb(NEW)-'source_revision_id'=to_jsonb(OLD)-'source_revision_id'
   and private.qs_detaching(OLD.source_revision_id,OLD.revision_id) then return NEW; end if;
  if row(NEW.revision_id,NEW.edition_id,NEW.operation_id,NEW.request_hash,NEW.source_revision_id,NEW.source_generation,NEW.source_count,NEW.source_digest,NEW.allocation_source_group_id,NEW.allocation_request_hash)
   is distinct from row(OLD.revision_id,OLD.edition_id,OLD.operation_id,OLD.request_hash,OLD.source_revision_id,OLD.source_generation,OLD.source_count,OLD.source_digest,OLD.allocation_source_group_id,OLD.allocation_request_hash) then
   -- The allocator fills its audit lookup once, before any copy page.
   if not (OLD.allocation_source_group_id is null and NEW.allocation_source_group_id is not null
    and OLD.step=0 and to_jsonb(NEW)-array['allocation_source_group_id','allocation_request_hash']=to_jsonb(OLD)-array['allocation_source_group_id','allocation_request_hash']) then
    raise exception 'Identità della copia immutabile.' using errcode='23514';
   end if;
  end if;
  if NEW.actor_id is distinct from OLD.actor_id and not (NEW.actor_id is null and not exists(select 1 from public.profiles where id=OLD.actor_id)) then
   raise exception 'Autore della copia immutabile.' using errcode='23514'; end if;
 end if;
 return NEW;
end $$;

-- List only actionable draft IDs. Counts and diffs are computed on demand.
create function public.admin_discardable_drafts(targets uuid[]) returns setof uuid
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
begin
 perform private.qs_admin();
 if cardinality(targets)>100 then raise exception 'Troppi gruppi.' using errcode='22023'; end if;
 if not exists(select 1 from private.admin_transport_gate where singleton and enabled) then return; end if;
 return query
 select d.id from public.edition_revisions d
 join public.quiz_editions e on e.id=d.edition_id
 join public.edition_revisions p on p.id=e.active_revision_id and p.edition_id=e.id
 left join private.revision_storage s on s.revision_id=d.id
 left join private.draft_copy_jobs j on j.revision_id=d.id
 where d.id=any(targets) and e.visibility='published' and p.status='published'
 and d.status='draft' and d.published_at is null and d.id<>p.id
 and (s.revision_id is null or (s.backend='legacy' and s.state='ready' and j.revision_id is null)
      or (s.backend='versions' and j.state='complete' and j.phase='complete' and j.completed_at is not null))
 and not exists(select 1 from public.edition_revisions r where r.edition_id=e.id and r.status='draft' and r.id<>d.id)
 and not exists(select 1 from public.edition_revisions r where r.source_revision_id=d.id)
 and not exists(select 1 from public.edition_lifecycle_metadata where copied_from_revision_id=d.id)
 and not exists(select 1 from private.revision_storage where source_revision_id=d.id)
 and not exists(select 1 from private.draft_copy_jobs where source_revision_id=d.id)
 and not exists(select 1 from private.revision_validation where revision_id=d.id and generation=s.generation and status='running')
 and not exists(select 1 from private.publication_receipts where revision_id=d.id)
 and not exists(select 1 from public.attempts where revision_id=d.id)
 and not exists(select 1 from public.attempt_answers where revision_id=d.id);
end $$;

create function public.preview_draft_discard(group_id uuid,draft_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare
 d public.edition_revisions; e public.quiz_editions; p public.edition_revisions;
 s private.revision_storage; changes jsonb; total bigint; legacy_digest bytea;
begin
 perform private.qs_admin();
 if not exists(select 1 from public.admin_discardable_drafts(array[draft_id])) then
  raise exception 'Bozza non disponibile.' using errcode='40001'; end if;
 select * into strict d from public.edition_revisions where edition_id=group_id and id=draft_id;
 select * into strict e from public.quiz_editions where id=group_id;
 select * into strict p from public.edition_revisions where id=e.active_revision_id;
 select * into s from private.revision_storage where revision_id=draft_id;

 if s.backend='versions' then
  changes:=private.qs_admin_import_overview(d.id)->'changes';
  select count(*) into total from private.revision_question_memberships where revision_id=d.id;
 else
  -- Legacy children may change independently of the header timestamp.
  with items as (
   select q.revision_id,q.question_id,q.position,private.qs_hash(
    (jsonb_build_array(q.type,q.prompt,q.options,q.metadata,k.correct_option_id,k.accepted_answers,k.explanation))::text) h
   from public.revision_questions q left join public.revision_answer_keys k using(revision_id,question_id)
   where q.revision_id in (d.id,p.id)
  )
  select count(a.question_id),private.qs_lifecycle_digest(jsonb_build_array(a.question_id,a.position,a.h)
   order by a.question_id collate "C") filter(where a.question_id is not null),
   case when not exists(select 1 from private.revision_storage where revision_id=p.id and backend='versions') then
    jsonb_build_object('added',count(*) filter(where b.question_id is null),
     'modified',count(*) filter(where a.h<>b.h),'removed',count(*) filter(where a.question_id is null)) end
  into total,legacy_digest,changes from (select * from items where revision_id=d.id) a
   full join (select * from items where revision_id=p.id) b using(question_id);
 end if;
 return jsonb_build_object('groupId',e.id,'draftId',d.id,'activeId',p.id,
  'name',coalesce(e.display_name,p.title,d.title),'number',d.number,'count',total,'changes',changes,
  'version',encode(private.qs_hash(jsonb_build_array(d.id,d.updated_at,d.number,d.title,d.filters,d.settings,
   e.updated_at,e.display_name,e.active_revision_id,s.backend,s.generation,legacy_digest,total)::text),'hex'));
end $$;

create function public.discard_quiz_draft(actor_id uuid,group_id uuid,draft_id uuid,active_id uuid,expected_version text)
returns uuid language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s'
as $$
declare snapshot jsonb;
 old_claims text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_role text:=current_setting('request.jwt.claim.role',true);
begin
 if current_setting('role',true) is distinct from 'service_role' or auth.role() is distinct from 'service_role' or actor_id is null then
  raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',actor_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated')::text,true);
 perform private.qs_admin();
 perform private.qs_lock_group(group_id);
 perform id from public.edition_revisions where edition_id=group_id and id in (draft_id,active_id) order by id for update;
 perform 1 from private.revision_storage where revision_id=draft_id for update;
 perform 1 from private.draft_copy_jobs where revision_id=draft_id for update;
 perform 1 from private.admin_transport_gate where singleton and enabled for share;
 perform 1 from public.profiles where id=actor_id for share;
 perform 1 from auth.users where id=actor_id for share;
 snapshot:=public.preview_draft_discard(group_id,draft_id);
 if (snapshot->>'activeId')::uuid is distinct from active_id or snapshot->>'version' is distinct from expected_version then
  raise exception 'La bozza è cambiata.' using errcode='40001'; end if;

 insert into private.discarded_drafts(revision_id,edition_id,publication_id,revision_number,actor_id,edited_by,
  import_origin,import_fingerprint,incremental_imports,version_hash)
 select id,edition_id,active_id,number,actor_id,edited_by,import_origin,import_fingerprint,incremental_imports,expected_version
 from public.edition_revisions where id=draft_id and edition_id=group_id and status='draft';
 insert into private.discarded_operations
 select revision_id,edition_id,operation_id,b.actor_id,'batch',to_jsonb(b)-'actor_id' from private.import_batches b where revision_id=draft_id
 union all
 select revision_id,edition_id,operation_id,j.actor_id,'fork',to_jsonb(j)-'actor_id' from private.draft_copy_jobs j where revision_id=draft_id;

 -- Immutable physical questions and keys belong to the group, not a draft.
 delete from private.import_batches where revision_id=draft_id;
 delete from private.draft_copy_jobs where revision_id=draft_id;
 delete from private.certification_pages where revision_id=draft_id;
 delete from private.certification_progress where revision_id=draft_id;
 delete from private.revision_validation_errors where revision_id=draft_id;
 delete from private.revision_validation where revision_id=draft_id;
 delete from private.revision_summaries where revision_id=draft_id;
 delete from private.revision_inventory where revision_id=draft_id;
 delete from private.revision_slot_counts where revision_id=draft_id;
 delete from private.revision_filter_values where revision_id=draft_id;
 delete from private.revision_filter_definitions where revision_id=draft_id;
 delete from private.revision_question_memberships where revision_id=draft_id;
 delete from private.revision_storage where revision_id=draft_id;
 delete from public.revision_answer_keys where revision_id=draft_id;
 delete from public.revision_questions where revision_id=draft_id;
 delete from public.edition_revisions where id=draft_id and edition_id=group_id and status='draft' and id<>active_id;
 if not found then raise exception 'Bozza non disponibile.' using errcode='40001'; end if;
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 perform set_config('request.jwt.claim.role',coalesce(old_role,''),true);
 return draft_id;
end $$;
revoke all on function public.admin_discardable_drafts(uuid[]), public.preview_draft_discard(uuid,uuid),
 public.discard_quiz_draft(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_discardable_drafts(uuid[]),public.preview_draft_discard(uuid,uuid) to authenticated;
grant execute on function public.discard_quiz_draft(uuid,uuid,uuid,uuid,text) to service_role;

-- Unlike incremental operations, whole-document replacements have no client
-- operation UUID. Bind their signed preview to the group's discard count.
create function public.draft_discard_count(slug_value text,group_number integer) returns bigint
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.qs_admin();
 return (select count(*) from private.discarded_drafts d join public.quiz_editions e on e.id=d.edition_id
  join public.quizzes q on q.id=e.quiz_id where q.slug=slug_value and e.number=group_number);
end $$;
revoke all on function public.draft_discard_count(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.draft_discard_count(text,integer) to authenticated;

alter function public.qs_admin_initialize(uuid,text,jsonb) set schema private;
revoke all on function private.qs_admin_initialize(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function public.qs_admin_initialize(actor_id uuid,operation text,input jsonb) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare target uuid; slug_value text;
begin
 if current_setting('role',true) is distinct from 'service_role' or auth.role() is distinct from 'service_role'
  or not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=actor_id and
   p.role='admin' and p.approval_status='approved' and u.email_confirmed_at is not null) then
  raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
 if operation='import' and input->>'action'='draft-revision' then
  slug_value:=input->'document'->'quiz'->>'slug';
  perform pg_advisory_xact_lock(hashtextextended(slug_value,0));
  perform 1 from public.quizzes where slug=slug_value for update;
  select e.id into target from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id
   where q.slug=slug_value and e.number=(input->'document'->'edition'->>'number')::integer for update of e;
  if coalesce(input->>'discardCount','0')<>(select count(*)::text from private.discarded_drafts where edition_id=target) then
   raise exception 'Riapri l’anteprima.' using errcode='40001'; end if;
  input:=input-'discardCount';
 end if;
 return private.qs_admin_initialize(actor_id,operation,input);
end $$;
revoke all on function public.qs_admin_initialize(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_admin_initialize(uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
