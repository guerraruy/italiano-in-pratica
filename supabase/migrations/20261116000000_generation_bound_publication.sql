-- S-QS-07: dormant certification/publication. No population, backend switch or FK change.
set local lock_timeout='5s';
set local statement_timeout='60s';

create table private.certification_progress (
 revision_id uuid not null, generation bigint not null, rule_version text not null default 'question-storage-v1' check(rule_version='question-storage-v1'),
 phase text not null check(phase in ('header','declarations','questions','coverage','complete','failed')),
 step bigint not null default 0 check(step>=0), cursor jsonb,
 expected_pointer uuid, header jsonb not null, actor_id uuid references public.profiles(id) on delete set null,
 primary key(revision_id,generation,rule_version),
 foreign key(revision_id,generation,rule_version) references private.revision_validation(revision_id,generation,rule_version)
);
create index qs_cert_actor_idx on private.certification_progress(actor_id);
create table private.publication_receipts (
 revision_id uuid primary key references private.revision_storage(revision_id),
 generation bigint not null, rule_version text not null check(rule_version='question-storage-v1'),
 content_digest bytea not null check(octet_length(content_digest)=32),
 actor_id uuid references public.profiles(id) on delete set null,
 expected_pointer uuid, transaction_id xid8 not null, published_at timestamptz not null,
 foreign key(revision_id,generation,rule_version) references private.revision_validation(revision_id,generation,rule_version)
);
create index qs_publication_actor_idx on private.publication_receipts(actor_id);
alter table private.certification_progress enable row level security;
alter table private.publication_receipts enable row level security;
revoke all on private.certification_progress,private.publication_receipts from public,anon,authenticated,service_role;

create function private.qs_publication_intent(target uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select coalesce(private.is_admin(),false) and exists(
 select 1 from private.publication_receipts p join private.revision_storage s using(revision_id)
 join private.revision_validation v on v.revision_id=p.revision_id and v.generation=p.generation and v.rule_version=p.rule_version
 join private.revision_summaries m on m.revision_id=p.revision_id
 where p.revision_id=target and p.transaction_id=pg_current_xact_id()
 and p.actor_id=auth.uid() and s.backend='versions' and s.state='ready'
 and s.generation=p.generation and v.status='complete' and m.complete
 and m.generation=p.generation and m.rule_version=p.rule_version
 and m.content_digest=p.content_digest and s.verified_digest=p.content_digest
 and m.question_count=s.verified_count and v.rolling_digest=p.content_digest);
$$;
-- Boolean-only trigger composition boundary; no storage/key read grant.
create function public.qs_publication_guard(target uuid) returns boolean
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
begin
 -- Nonadmins get the same neutral result before any target lookup. The other
 -- status/header/RLS guards still independently reject unauthorized publication.
 if not coalesce(private.is_admin(),false) then return null; end if;
 if not exists(select 1 from private.revision_storage where revision_id=target and backend='versions') then return null; end if;
 return private.qs_publication_intent(target);
end $$;
revoke all on function public.qs_publication_guard(uuid) from public,anon,authenticated,service_role;
grant execute on function public.qs_publication_guard(uuid) to authenticated;

create or replace function private.qs_derived_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare fingerprint bytea; generation_now bigint; item jsonb;
begin
  -- Preserve account erasure even for a historical validation record.
  if TG_TABLE_NAME='revision_validation' and TG_OP='UPDATE' then
    if NEW.initiated_by is null and OLD.initiated_by is not null and
      to_jsonb(NEW)-'initiated_by'=to_jsonb(OLD)-'initiated_by' and
      not exists(select 1 from public.profiles where id=OLD.initiated_by) then return NEW; end if;
  end if;
  perform private.qs_lock_revision(case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end);
  if exists(select 1 from private.revision_validation v join private.revision_storage s using(revision_id,generation)
    where v.revision_id=case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end and v.status='complete') then
    raise exception 'Certificazione sigillata: modifica prima la bozza.' using errcode='23514';
  end if;
  if exists(select 1 from public.edition_revisions where id=case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end and status='published') then
    raise exception 'Riepilogo pubblicato immutabile.' using errcode='23514';
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  if TG_OP='UPDATE' and NEW.revision_id is distinct from OLD.revision_id then
    raise exception 'La revisione non può cambiare.' using errcode='23514';
  end if;
  if TG_TABLE_NAME<>'revision_validation_errors' then
    select generation into generation_now from private.revision_storage where revision_id=NEW.revision_id;
    if NEW.generation is distinct from generation_now and not
      (TG_TABLE_NAME='revision_validation' and TG_OP='UPDATE' and
        to_jsonb(NEW)->>'status'='failed' and
        to_jsonb(NEW)-array['status','completed_at']=to_jsonb(OLD)-array['status','completed_at']) then
      raise exception 'Generazione non aggiornata.' using errcode='40001';
    end if;
  end if;
  if TG_TABLE_NAME='revision_inventory' then
    fingerprint:=private.qs_hash(NEW.value);
    if exists(select 1 from private.revision_inventory i where i.revision_id=NEW.revision_id and i.dimension=NEW.dimension
      and i.value_hash=fingerprint and i.value is distinct from NEW.value) then
      raise exception 'Collisione del valore di inventario.' using errcode='23514';
    end if;
    if NEW.value_hash is not null and NEW.value_hash is distinct from fingerprint then
      raise exception 'Impronta di inventario non valida.' using errcode='23514';
    end if;
    NEW.value_hash:=fingerprint;
  elsif TG_TABLE_NAME='revision_slot_counts' then
    if (NEW.block_kind='pronouns' and (jsonb_array_length(NEW.block_key)<>1 or jsonb_typeof(NEW.block_key->0) is distinct from 'string' or NEW.block_key->>0 not in
      ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') or NEW.slot_key not in
      ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine'))) or
      (NEW.block_kind<>'pronouns' and (jsonb_array_length(NEW.block_key)<>3 or
        jsonb_typeof(NEW.block_key->0) is distinct from 'string' or length(private.qs_trim(NEW.block_key->>0))=0 or
        jsonb_typeof(NEW.block_key->1) is distinct from 'string' or length(private.qs_trim(NEW.block_key->>1))=0)) then
      raise exception 'Blocco di copertura non valido.' using errcode='23514';
    end if;
    if NEW.block_kind='personal-six-person' and (NEW.block_key->>1 in ('gerundio','participio passato','imperativo') or
      NEW.block_key->2 is distinct from 'null'::jsonb or NEW.slot_key not in ('io','tu','lui/lei','noi','voi','loro')) or
      NEW.block_kind='impersonal-single-form' and (NEW.block_key->>1 not in ('gerundio','participio passato') or
        NEW.block_key->2 is distinct from 'null'::jsonb or NEW.slot_key<>'single') or
      NEW.block_kind='imperative-four-person' and (NEW.block_key->>1<>'imperativo' or
        lower(NEW.block_key->>0) in ('potere','dovere','bastare','appartenere') or
        coalesce(NEW.block_key->>2,'') not in ('affirmative','negative') or NEW.slot_key not in ('tu','Lei','noi','voi')) then
      raise exception 'Posto di copertura non valido.' using errcode='23514';
    end if;
    -- Bound tuple hash width while keeping original tuple for exact rechecks.
    item:=NEW.block_key;
    fingerprint:=private.qs_hash(private.qs_canonical(item));
    if exists(select 1 from private.revision_slot_counts s where s.revision_id=NEW.revision_id and s.block_kind=NEW.block_kind
      and s.block_hash=fingerprint and s.block_key is distinct from item) then
      raise exception 'Collisione del blocco di copertura.' using errcode='23514';
    end if;
    if NEW.block_hash is not null and NEW.block_hash is distinct from fingerprint then
      raise exception 'Impronta di copertura non valida.' using errcode='23514';
    end if;
    NEW.block_hash:=fingerprint;
  end if;
  return NEW;
end;
$$;

create or replace function private.qs_invalidate(target uuid) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
 update private.revision_storage set generation=generation+1,state='copying',verified_digest=null,verified_count=null,verified_at=null where revision_id=target;
 update private.revision_validation set status='failed',completed_at=clock_timestamp() where revision_id=target and status in ('running','complete');
 update private.revision_summaries set complete=false,generation=generation+1 where revision_id=target;
end $$;

create or replace function private.qs_registry_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; fingerprint bytea; total bigint;
begin
 target:=case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end;
 perform private.qs_lock_revision(target);
 if TG_OP<>'INSERT' then
  if TG_OP='DELETE' and exists(select 1 from public.edition_revisions where id=target and status='published') then
   raise exception 'Registro pubblicato immutabile.' using errcode='23514'; end if;
  if TG_OP='UPDATE' then
   if row(NEW.revision_id,NEW.edition_id,NEW.backend) is distinct from row(OLD.revision_id,OLD.edition_id,OLD.backend) or NEW.generation<OLD.generation then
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

create or replace function private.qs_header_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if TG_OP='DELETE' then
    if exists(select 1 from private.revision_storage where source_revision_id=OLD.id and state='copying') then
      raise exception 'La revisione è origine di una copia in corso.' using errcode='23514';
    end if;
    return OLD;
  end if;
  if exists(select 1 from private.revision_storage where revision_id=NEW.id and backend='versions') then
    if (NEW.status='published' and not private.qs_publication_intent(NEW.id)) or NEW.filters<>'[]'::jsonb then
      raise exception 'Pubblicazione del nuovo backend non ancora abilitata.' using errcode='23514';
    end if;
  end if;
  return NEW;
end;
$$;

create or replace function private.qs_pointer_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if NEW.active_revision_id is not null and exists(select 1 from private.revision_storage where revision_id=NEW.active_revision_id and backend='versions') then
    if TG_OP='INSERT' or row(NEW.active_revision_id,NEW.visibility) is distinct from row(OLD.active_revision_id,OLD.visibility) then
      if not private.qs_publication_intent(NEW.active_revision_id) or not exists(select 1 from private.publication_receipts where revision_id=NEW.active_revision_id and expected_pointer is not distinct from OLD.active_revision_id) then
        raise exception 'Pubblicazione certificata richiesta.' using errcode='23514'; end if;
    end if;
  end if;
  return NEW;
end;
$$;

create or replace function public.guard_revision_snapshot() returns trigger
language plpgsql set search_path = '' as $$
declare certified boolean;
begin
  if TG_OP='DELETE' and current_user='postgres' and OLD.edition_id::text=current_setting('app.deleting_group',true) then return OLD; end if;
  if TG_OP <> 'INSERT' and OLD.status = 'published' then
    raise exception 'Published revision snapshot is immutable' using errcode = '23514';
  end if;
  if TG_OP = 'INSERT' and NEW.status = 'published' then
    raise exception 'Create a draft before publishing' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and NEW.status = 'published' then
    certified:=public.qs_publication_guard(NEW.id);
    if certified is not null then
      if not certified then raise exception 'Intento di pubblicazione richiesto.' using errcode='42501'; end if;
      return NEW;
    end if;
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

create or replace function private.qs_import_begin(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare actor uuid; eid uuid:=(input->>'groupId')::uuid; src uuid:=(input->>'sourceId')::uuid;
  op uuid:=(input->>'operationId')::uuid; pointer uuid:=(input->>'activeRevisionId')::uuid;
  h bytea:=private.qs_hash(private.qs_canonical(input)); job private.draft_copy_jobs;
  source public.edition_revisions; ss private.revision_storage; target uuid; n integer; count_source bigint:=0; digest bytea;
begin
  actor:=private.qs_admin();
  if input is null or octet_length(input::text)>16384 or eid is null or op is null
    or input-array['groupId','sourceId','operationId','activeRevisionId','title','settings','recovery']<>'{}'::jsonb then
    raise exception 'Richiesta non valida.' using errcode='22023';
  end if;
  -- Cross-group copies lock family and group identities deterministically.
  perform 1 from public.quizzes where id in (select quiz_id from public.quiz_editions where id=eid or id=(select edition_id from public.edition_revisions where id=src)) order by id for share;
  perform 1 from public.quiz_editions where id=eid or id=(select edition_id from public.edition_revisions where id=src) order by id for update;
  actor:=private.qs_admin();
  select * into job from private.draft_copy_jobs where edition_id=eid and operation_id=op;
  if found then
    if job.actor_id is distinct from actor or job.request_hash<>h then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
    return jsonb_build_object('revisionId',job.revision_id,'state',job.state,'step',job.step,'generation',job.target_generation,'replayed',true);
  end if;
  if not exists(select 1 from public.quiz_editions where id=eid and visibility<>'archived' and active_revision_id is not distinct from pointer)
    or exists(select 1 from public.edition_revisions where edition_id=eid and status='draft') then
    raise exception 'Gruppo o bozza modificati.' using errcode='40001';
  end if;
  if src is not null then
    perform 1 from public.edition_revisions where id=src for update;
    select * into source from public.edition_revisions where id=src;
    select * into ss from private.revision_storage where revision_id=src for update;
    if source.id is null or ss.revision_id is null or
      not ((ss.backend='legacy' and ss.state='ready' and source.status='published') or
        (ss.backend='versions' and source.status='published' and ss.state='ready') or
        (ss.backend='versions' and source.status='draft' and exists(select 1 from private.draft_copy_jobs where revision_id=src and state='complete')))
      or (source.edition_id=eid and src is distinct from pointer and input->'recovery' is distinct from 'true'::jsonb)
      or (input?'recovery' and (input->'recovery' is distinct from 'true'::jsonb or source.edition_id<>eid or source.status<>'published'))
      or (select primary_category from public.quizzes where id=(select quiz_id from public.quiz_editions where id=eid)) is distinct from
        (select primary_category from public.quizzes where id=(select quiz_id from public.quiz_editions where id=source.edition_id)) then
      raise exception 'Origine non certificata o incompatibile.' using errcode='40001';
    end if;
    select count(*) into count_source from private.revision_question_memberships where revision_id=src;
    if ss.backend='legacy' and (ss.verified_count is distinct from count_source or ss.verified_digest is null) then
      raise exception 'Origine non certificata.' using errcode='40001';
    end if;
    digest:=private.qs_membership_digest(src);
  elsif exists(select 1 from public.edition_revisions where edition_id=eid) then
    raise exception 'Seleziona una revisione di origine.' using errcode='22023';
  end if;
  select coalesce(max(number),0)+1 into n from public.edition_revisions where edition_id=eid;
  insert into public.edition_revisions(edition_id,number,title,settings,filters,source_revision_id,edited_by)
    values(eid,n,coalesce(source.title,input->>'title'),coalesce(source.settings,input->'settings'),'[]',
      case when source.edition_id=eid and source.status='published' then src end,actor) returning id into target;
  insert into private.revision_storage(revision_id,edition_id,backend,state,source_revision_id,source_generation,fork_operation_id,fork_request_hash)
    values(target,eid,'versions','copying',src,ss.generation,op,h);
  insert into private.draft_copy_jobs(revision_id,edition_id,operation_id,actor_id,request_hash,source_revision_id,source_generation,
    source_count,source_digest,expected_active_revision,state,phase,completed_at)
    values(target,eid,op,actor,h,src,ss.generation,count_source,digest,pointer,
      case when src is null then 'complete' else 'copying' end,case when src is null then 'complete' else 'definitions' end,
      case when src is null then now() end);
  return jsonb_build_object('revisionId',target,'state',case when src is null then 'complete' else 'copying' end,'step',0,'generation',0,'replayed',false);
end;
$$;

-- Complete coverage work, including missing advertised pairs and both observed
-- imperative polarities. Keyset pages never send this relation to a browser.
create function private.qs_cert_slots(target uuid, after_key jsonb default null, page_size integer default 500)
returns table(work_key jsonb,candidate_count bigint,required_count integer)
language sql stable set search_path='' set statement_timeout='60s' as $$
 with pairs as (
  select distinct verb,tense from private.revision_question_memberships where revision_id=target and verb is not null
  union
  select v.value,t.value from private.revision_filter_values v join private.revision_filter_values t
   on t.revision_id=v.revision_id and t.filter_key='tense' where v.revision_id=target and v.filter_key='verb'
 ), blocks as (
  select case when tense='imperativo' then 'imperative-four-person' when tense in ('gerundio','participio passato') then 'impersonal-single-form' else 'personal-six-person' end kind,
   jsonb_build_array(verb,tense,p.polarity) block,
   case when tense='imperativo' then array['tu','Lei','noi','voi'] when tense in ('gerundio','participio passato') then array['single'] else array['io','tu','lui/lei','noi','voi','loro'] end slots
  from pairs cross join lateral unnest(case when tense='imperativo' then array['affirmative','negative'] else array[null::text] end) p(polarity)
  where not(tense='imperativo' and lower(verb) in ('potere','dovere','bastare','appartenere'))
  union all
  select 'pronouns',jsonb_build_array(category),array['io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine'] from (
   select distinct category from private.revision_question_memberships where revision_id=target
   union select value from private.revision_filter_values where revision_id=target and filter_key='category'
  ) c where category in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed')
 ), keys as (
  select jsonb_build_array(kind,block,slot) work_key,kind,block,slot,cardinality(slots) required_count
  from blocks cross join lateral unnest(slots) s(slot)
 ), page as materialized (
  select * from keys where after_key is null or work_key>after_key order by work_key limit page_size
 ) select work_key,
 (select count(*) from private.revision_question_memberships m where m.revision_id=target and (
  (kind='pronouns' and m.category=block->>0 and m.pronoun_variant=slot) or
  (kind<>'pronouns' and private.qs_hash(m.verb)=private.qs_hash(block->>0) and m.verb=block->>0
   and private.qs_hash(m.tense)=private.qs_hash(block->>1) and m.tense=block->>1
   and m.polarity is not distinct from block->>2 and coalesce(m.person,'single')=slot)
 )), required_count from page;
$$;

create function private.qs_cert_header(target uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('schemaVersion',r.schema_version,'quiz',jsonb_strip_nulls(jsonb_build_object('slug',q.slug,'title',q.title,'description',q.description,'level',q.level)),
 'edition',jsonb_build_object('number',e.number,'title',r.title,'settings',r.settings),'primaryCategory',q.primary_category)
 from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id where r.id=target;
$$;

create function private.qs_cert_begin(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; expected bigint;
 pointer uuid; actor uuid; s private.revision_storage; h jsonb; run private.revision_validation;
begin
 actor:=private.qs_admin();
 target:=(input->>'revisionId')::uuid;expected:=(input->>'generation')::bigint;pointer:=(input->>'activeRevisionId')::uuid;
 if input is null or octet_length(input::text)>16384 or target is null or expected is null or input-array['revisionId','generation','activeRevisionId']<>'{}' then
  raise exception 'Richiesta di certificazione non valida.' using errcode='22023'; end if;
 s:=private.qs_admin_draft(target,expected,pointer);
 select * into run from private.revision_validation where revision_id=target and generation=expected and rule_version='question-storage-v1';
 if found then
  if not exists(select 1 from private.certification_progress where revision_id=target and generation=expected and actor_id=actor and expected_pointer is not distinct from pointer) then
   raise exception 'Certificazione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('status',run.status,'generation',expected,'step',(select step from private.certification_progress where revision_id=target and generation=expected));
 end if;
 -- Job completion is necessary, not a publication certificate. Later edits are
 -- certified as current content, not incorrectly compared to the source copy.
 if not exists(select 1 from private.draft_copy_jobs j where j.revision_id=target and j.state='complete' and j.phase='complete'
  and j.completed_at is not null and j.edition_id=s.edition_id and j.operation_id=s.fork_operation_id and j.request_hash=s.fork_request_hash
  and j.source_revision_id is not distinct from s.source_revision_id and j.source_generation is not distinct from s.source_generation
  and (j.source_revision_id is null or j.source_digest is not null)) then
  raise exception 'Preparazione della bozza incoerente.' using errcode='23514'; end if;
 select jsonb_build_object('schemaVersion',r.schema_version,'quiz',jsonb_strip_nulls(jsonb_build_object('slug',q.slug,'title',q.title,'description',q.description,'level',q.level)),
  'edition',jsonb_build_object('number',e.number,'title',r.title,'settings',r.settings),'primaryCategory',q.primary_category) into h
 from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id where r.id=target;
 if octet_length(h::text)>2097152 then raise exception 'Intestazione troppo grande.' using errcode='54000'; end if;
 delete from private.revision_summaries where revision_id=target;
 delete from private.revision_inventory where revision_id=target;
 delete from private.revision_slot_counts where revision_id=target;
 insert into private.revision_validation(revision_id,generation,rule_version,status,rolling_digest,initiated_by)
 values(target,expected,'question-storage-v1','running',sha256(convert_to('question-storage-v1','UTF8')),actor);
 insert into private.certification_progress(revision_id,generation,phase,expected_pointer,header,actor_id)
 values(target,expected,'header',pointer,h,actor);
 return jsonb_build_object('status','running','generation',expected,'step',0);
end $$;

-- Protected read and attestation use identical deterministic page construction.
create function private.qs_cert_page(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; g bigint;
 cap integer; p private.certification_progress; v private.revision_validation;
 row record; items jsonb:='[]'; item jsonb; next_cursor jsonb; used integer:=0; exhausted boolean:=true; actor uuid;
begin
 actor:=private.qs_admin();
 target:=(input->>'revisionId')::uuid;g:=(input->>'generation')::bigint;cap:=coalesce((input->>'limit')::integer,500);
 if input is null or octet_length(input::text)>16384 or target is null or g is null or cap not between 1 and 500
  or input-array['revisionId','generation','limit']<>'{}' then raise exception 'Pagina non valida.' using errcode='22023'; end if;
 perform private.qs_lock_revision(target);
 select * into p from private.certification_progress where revision_id=target and generation=g;
 perform private.qs_admin_draft(target,g,p.expected_pointer);
 if p.header is distinct from private.qs_cert_header(target) then raise exception 'Intestazione modificata: ripeti la certificazione.' using errcode='40001'; end if;
 if p.actor_id is distinct from actor then raise exception 'Certificazione non disponibile.' using errcode='42501'; end if;
 select * into v from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1';
 if v.status<>'running' then return jsonb_build_object('status',v.status,'step',p.step,'errors',v.error_count); end if;
 if p.phase='header' then items:=jsonb_build_array(jsonb_build_object('key','header','document',p.header));
 else
 for row in
  with declarations as (
   select jsonb_build_array(d.position,-1) key,jsonb_build_object('kind','definition','data',to_jsonb(d)-'revision_id') document
   from private.revision_filter_definitions d where p.phase='declarations' and revision_id=target
   union all
   select jsonb_build_array(d.position,f.position),jsonb_build_object('kind','value','data',to_jsonb(f)-array['revision_id','value_hash'])
   from private.revision_filter_values f join private.revision_filter_definitions d using(revision_id,filter_key)
   where p.phase='declarations' and f.revision_id=target
  ), work as (
   select key,document from declarations
   union all
   select to_jsonb(m.position),jsonb_build_object('id',m.question_id,'document',private.qs_question_document(m.version_id))
   from private.revision_question_memberships m where p.phase='questions' and revision_id=target
    and (p.cursor is null or m.position>(p.cursor#>>'{}')::bigint)
   union all
   select work_key,jsonb_build_object('candidateCount',candidate_count,'requiredCount',required_count)
   from private.qs_cert_slots(case when p.phase='coverage' then target end,p.cursor,cap+1) where p.phase='coverage'
  ) select * from work where p.cursor is null or key>p.cursor order by key limit cap+1
 loop
  item:=jsonb_build_object('key',row.key,'document',row.document);
  if jsonb_array_length(items)>=cap or (used+octet_length(item::text)>520000 and jsonb_array_length(items)>0) then exhausted:=false;exit; end if;
  if octet_length(item::text)>2097152 then raise exception 'Elemento troppo grande per la certificazione.' using errcode='54000'; end if;
  items:=items||jsonb_build_array(item);used:=used+octet_length(item::text);next_cursor:=row.key;
 end loop;
 end if;
 return jsonb_build_object('status','running','step',p.step,'phase',p.phase,'items',items,'cursor',next_cursor,'exhausted',exhausted,
  'pageHash',encode(private.qs_hash(private.qs_canonical(jsonb_build_object('phase',p.phase,'cursor',p.cursor,'items',items,'exhausted',exhausted))),'hex'));
end $$;

create function private.qs_cert_error(target uuid,g bigint,path text,message text) returns void
language plpgsql set search_path='' as $$
declare n bigint;
begin
 update private.revision_validation set error_count=error_count+1 where revision_id=target and generation=g and rule_version='question-storage-v1' returning error_count into n;
 if n<=1000 then insert into private.revision_validation_errors values(target,g,'question-storage-v1',n,path,message); end if;
end $$;

create table private.certification_pages (
 revision_id uuid not null,generation bigint not null,rule_version text not null default 'question-storage-v1',step bigint not null,
 request_hash bytea not null check(octet_length(request_hash)=32),
 primary key(revision_id,generation,rule_version,step),
 foreign key(revision_id,generation,rule_version) references private.revision_validation(revision_id,generation,rule_version)
);
alter table private.certification_pages enable row level security;
revoke all on private.certification_pages from public,anon,authenticated,service_role;
create trigger qs_cert_page_immutable before update or delete on private.certification_pages for each row execute function private.qs_immutable();

create function private.qs_cert_attest(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; g bigint;
 p private.certification_progress; page jsonb; item jsonb; doc jsonb; d jsonb; row record; m private.revision_question_memberships;
 version private.question_versions; keyrow private.question_version_keys; errors jsonb:=coalesce(input->'errors','[]');
 h bytea; phase_next text; count_now bigint; selected_count bigint; engine_now text; actor uuid; invalid boolean;
begin
 actor:=private.qs_admin();
 target:=(input->>'revisionId')::uuid;g:=(input->>'generation')::bigint;
 if input is null or octet_length(input::text)>131072 or target is null or g is null or
  input-array['revisionId','generation','step','limit','pageHash','errors']<>'{}' or jsonb_typeof(errors)<>'array' or jsonb_array_length(errors)>1000
  or exists(select 1 from jsonb_array_elements(errors) e where jsonb_typeof(e)<>'object' or e-array['path','message']<>'{}'
   or jsonb_typeof(e->'path') is distinct from 'string' or length(e->>'path') not between 1 and 500
   or jsonb_typeof(e->'message') is distinct from 'string' or length(e->>'message') not between 1 and 500) then
  raise exception 'Attestazione non valida.' using errcode='22023'; end if;
 perform private.qs_lock_revision(target);
 select * into p from private.certification_progress where revision_id=target and generation=g for update;
 perform private.qs_admin_draft(target,g,p.expected_pointer);
 if p.header is distinct from private.qs_cert_header(target) then raise exception 'Intestazione modificata: ripeti la certificazione.' using errcode='40001'; end if;
 if p.actor_id is distinct from actor then raise exception 'Certificazione non disponibile.' using errcode='42501'; end if;
 if input->>'step' is null or (input->>'step')::bigint>p.step then raise exception 'Passo non valido.' using errcode='40001'; end if;
 if (input->>'step')::bigint<p.step then
  if not exists(select 1 from private.certification_pages where revision_id=target and generation=g and step=(input->>'step')::bigint
    and request_hash=private.qs_hash(private.qs_canonical(input))) then raise exception 'Ripetizione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('step',p.step,'replayed',true);
 end if;
 page:=private.qs_cert_page(jsonb_build_object('revisionId',target,'generation',g,'limit',coalesce((input->>'limit')::integer,500)));
 if page->>'status'<>'running' or input->>'pageHash' is distinct from page->>'pageHash' then
  raise exception 'Pagina modificata o certificazione conclusa.' using errcode='40001'; end if;
 for item in select * from jsonb_array_elements(errors) loop
  perform private.qs_cert_error(target,g,item->>'path',item->>'message');
 end loop;
 select rolling_digest into h from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1';
 for item in select * from jsonb_array_elements(page->'items') loop
  doc:=item->'document';
  if p.phase<>'questions' then h:=sha256(h||convert_to(private.qs_canonical(jsonb_build_array(p.phase,item)),'UTF8')); end if;
  if p.phase='header' then
   if doc->>'schemaVersion'<>'1' or doc->'edition'->'settings'->>'shuffleQuestions' is distinct from 'true' then
    perform private.qs_cert_error(target,g,'edition.settings.shuffleQuestions','La pubblicazione richiede schema 1 e domande mescolate.'); end if;
  elsif p.phase='declarations' then
   d:=doc->'data';
   if doc->>'kind'='definition' then
    if not exists(select 1 from private.revision_filter_values where revision_id=target and filter_key=d->>'filter_key') then
     perform private.qs_cert_error(target,g,'filters','Il filtro richiede almeno un valore.'); end if;
   else
    -- Actual inventory is produced later; inspect narrow membership metadata.
    if not exists(select 1 from private.revision_question_memberships observed join private.question_versions v using(version_id)
      where observed.revision_id=target and v.metadata->>(d->>'filter_key')=d->>'value') then
     perform private.qs_cert_error(target,g,'filters.'||(d->>'filter_key'),'Valore dichiarato senza domande.'); end if;
   end if;
  elsif p.phase='questions' then
   select * into m from private.revision_question_memberships where revision_id=target and position=(item->>'key')::bigint;
   select * into version from private.question_versions where version_id=m.version_id;
   select * into keyrow from private.question_version_keys where version_id=m.version_id;
   h:=sha256(h||convert_to(private.qs_canonical(jsonb_build_array('questions',jsonb_build_object(
    'position',m.position,'questionId',m.question_id,'contentHash',encode(version.content_hash,'hex')))),'UTF8'));
   invalid:=version.version_id is null or keyrow.version_id is null or doc->'document' is null
    or row(m.edition_id,m.question_id,m.type) is distinct from row(version.edition_id,version.question_id,version.type)
    or row(keyrow.edition_id,keyrow.question_id,keyrow.type) is distinct from row(version.edition_id,version.question_id,version.type)
    or row(m.category,m.verb,m.tense,m.polarity,m.person,m.pronoun_variant,m.subtopic) is distinct from
       row(version.metadata->>'category',version.metadata->>'verb',version.metadata->>'tense',version.metadata->>'polarity',version.metadata->>'person',version.metadata->>'pronounVariant',version.metadata->>'subtopic')
    or version.hash_version<>1 or version.content_hash is distinct from private.qs_hash(private.qs_canonical(doc->'document'));
   if invalid then perform private.qs_cert_error(target,g,'questions['||m.position||']','Riferimento o versione della domanda incoerente.');
   else
    begin perform private.qs_validate_question(m.edition_id,doc->'document');
    exception when check_violation then perform private.qs_cert_error(target,g,'questions['||m.position||']','Struttura della domanda non valida.'); end;
   end if;
   for row in select filter_key from private.revision_filter_definitions where revision_id=target loop
    if not(row.filter_key='subtopic' and not(version.metadata?'subtopic')) and
     not(row.filter_key='polarity' and m.tense is distinct from 'imperativo') and not exists(
      select 1 from private.revision_filter_values where revision_id=target and filter_key=row.filter_key
       and value_hash=private.qs_hash(version.metadata->>row.filter_key) and value=version.metadata->>row.filter_key) then
      perform private.qs_cert_error(target,g,'questions['||m.position||'].metadata.'||row.filter_key,'Valore assente dai filtri dichiarati.'); end if;
   end loop;
   if (m.verb is not null and p.header->'edition'->'settings'->>'questionSelection'='all-questions') or
    (m.category in ('reflexive-unstressed','reflexive-stressed','ne','reflexive-ne') and p.header->'edition'->'settings'->>'questionSelection' is distinct from 'all-questions') then
    perform private.qs_cert_error(target,g,'edition.settings.questionSelection','Selezione delle domande incompatibile.'); end if;
   if m.subtopic is not null and exists(select 1 from private.revision_question_memberships where revision_id=target and subtopic is null) and
     private.qs_label(coalesce((select display_label from private.revision_filter_values where revision_id=target and filter_key='subtopic' and value=m.subtopic),replace(m.subtopic,'-',' ')))=private.qs_label('Senza sottoargomento') then
    perform private.qs_cert_error(target,g,'filters.subtopic','Etichetta ambigua con Senza sottoargomento.'); end if;
   for row in select k dimension,val value from jsonb_each_text(version.metadata) t(k,val) where k in ('category','verb','tense','person','polarity','pronounVariant','subtopic')
    union all select 'subtopic','__unassigned' where m.subtopic is null loop
    insert into private.revision_inventory(revision_id,dimension,value_hash,value,generation,question_count)
    values(target,row.dimension,private.qs_hash(row.value),row.value,g,1)
    on conflict(revision_id,dimension,value_hash) do update set question_count=private.revision_inventory.question_count+1;
   end loop;
   update private.revision_validation set checked_count=checked_count+1,after_position=m.position where revision_id=target and generation=g and rule_version='question-storage-v1';
  elsif p.phase='coverage' then
   insert into private.revision_slot_counts(revision_id,block_kind,block_hash,block_key,slot_key,generation,candidate_count,required_count)
   values(target,item->'key'->>0,private.qs_hash(private.qs_canonical(item->'key'->1)),item->'key'->1,item->'key'->>2,g,(doc->>'candidateCount')::bigint,(doc->>'requiredCount')::integer);
   if (doc->>'candidateCount')::bigint<1 or (item->'key'->>0='impersonal-single-form' and (doc->>'candidateCount')::bigint<>1) then
    perform private.qs_cert_error(target,g,'coverage.'||(item->'key')::text,'Copertura incompleta o numero di forme impersonali non valido.'); end if;
  end if;
 end loop;
 update private.revision_validation set rolling_digest=h where revision_id=target and generation=g and rule_version='question-storage-v1';
 phase_next:=p.phase;
 if (page->>'exhausted')::boolean then
  phase_next:=case p.phase when 'header' then 'declarations' when 'declarations' then 'questions' when 'questions' then 'coverage' else 'complete' end;
 end if;
 update private.certification_progress set step=step+1,phase=phase_next,cursor=case when phase_next=p.phase then page->'cursor' end where revision_id=target and generation=g;
 if phase_next='complete' then
  select checked_count into count_now from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1';
  if count_now=0 or count_now<>(select count(*) from private.revision_question_memberships where revision_id=target) then
   perform private.qs_cert_error(target,g,'questions','Raccolta vuota o verifica incompleta.'); end if;
  if exists(select 1 from private.revision_validation where revision_id=target and generation=g and error_count>0) then
   update private.revision_validation set status='failed',completed_at=clock_timestamp() where revision_id=target and generation=g and rule_version='question-storage-v1';
   update private.certification_progress set phase='failed' where revision_id=target and generation=g;
  else
   engine_now:=case when p.header->>'primaryCategory'='conjugation' then 'conjugation'
    when p.header->>'primaryCategory'='pronouns' then 'pronouns' else 'independent' end;
   selected_count:=count_now;
   if engine_now='conjugation' or (engine_now='pronouns' and coalesce(p.header->'edition'->'settings'->>'questionSelection','one-per-slot')='one-per-slot') then
    select count(*) into selected_count from private.revision_slot_counts where revision_id=target and generation=g;
   end if;
   insert into private.revision_summaries values(target,g,'question-storage-v1',count_now,selected_count,engine_now,h,true);
   update private.revision_validation set status='complete',completed_at=clock_timestamp() where revision_id=target and generation=g and rule_version='question-storage-v1';
   update private.revision_storage set state='ready',verified_digest=h,verified_count=count_now,verified_at=clock_timestamp() where revision_id=target;
  end if;
 end if;
 insert into private.certification_pages(revision_id,generation,step,request_hash) values(target,g,p.step,private.qs_hash(private.qs_canonical(input)));
 return jsonb_build_object('step',p.step+1,'status',(select status from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1'));
end $$;

create function private.qs_publish(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; g bigint;
 pointer uuid; actor uuid; s private.revision_storage; moment timestamptz;
begin
 actor:=private.qs_admin();
 target:=(input->>'revisionId')::uuid;g:=(input->>'generation')::bigint;pointer:=(input->>'activeRevisionId')::uuid;
 if input is null or octet_length(input::text)>16384 or target is null or g is null or input->>'ruleVersion' is distinct from 'question-storage-v1'
  or input-array['revisionId','generation','activeRevisionId','ruleVersion']<>'{}' then raise exception 'Pubblicazione non valida.' using errcode='22023'; end if;
 s:=private.qs_admin_draft(target,g,pointer);
 if s.state<>'ready' or not exists(select 1 from private.revision_validation v join private.revision_summaries m using(revision_id,generation,rule_version)
   join private.certification_progress p using(revision_id,generation,rule_version)
   where v.revision_id=target and v.generation=g and v.rule_version='question-storage-v1' and v.status='complete' and p.phase='complete'
   and p.expected_pointer is not distinct from pointer and p.actor_id is not null and p.header=private.qs_cert_header(target) and m.complete
   and m.content_digest=v.rolling_digest and m.content_digest=s.verified_digest and m.question_count=s.verified_count and v.checked_count=m.question_count) then
  raise exception 'Certificazione incompleta o non aggiornata.' using errcode='40001'; end if;
 -- Require the initiating account still eligible, even if another admin publishes.
 if not exists(select 1 from private.certification_progress c join public.profiles p on p.id=c.actor_id
   join auth.users u on u.id=p.id where c.revision_id=target and c.generation=g and p.role='admin' and p.approval_status='approved' and u.email_confirmed_at is not null) then
  raise exception 'Autorizzazione della certificazione non più valida.' using errcode='42501'; end if;
 moment:=clock_timestamp();
 insert into private.publication_receipts values(target,g,'question-storage-v1',s.verified_digest,actor,pointer,pg_current_xact_id(),moment);
 update public.edition_revisions set status='published',published_at=moment,edited_by=actor,updated_at=greatest(moment,updated_at+interval '1 microsecond') where id=target;
 update public.quiz_editions set active_revision_id=target,visibility='published',updated_at=moment where id=s.edition_id;
 return jsonb_build_object('revisionId',target,'publishedAt',moment,'generation',g);
end $$;

-- Public operational entry points stay closed. No runtime toggle or test grant.
create function public.qs_begin_validation(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;
create function public.qs_validate_page(input jsonb) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ begin raise exception 'Certificazione operativa non ancora abilitata.' using errcode='55000'; end $$;
create function public.qs_publish(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;
create function public.qs_recover(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;

create function private.qs_cert_record_guard() returns trigger
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
begin
 if TG_OP='UPDATE' and NEW.actor_id is null and OLD.actor_id is not null and to_jsonb(NEW)-'actor_id'=to_jsonb(OLD)-'actor_id'
   and not exists(select 1 from public.profiles where id=OLD.actor_id) then return NEW; end if;
 if TG_TABLE_NAME='publication_receipts' and TG_OP<>'INSERT' then raise exception 'Ricevuta immutabile.' using errcode='23514'; end if;
 perform private.qs_lock_revision(case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end);
 if exists(select 1 from public.edition_revisions where id=case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end and status='published') then
  raise exception 'Certificazione pubblicata immutabile.' using errcode='23514'; end if;
 if TG_TABLE_NAME='certification_progress' and TG_OP<>'INSERT' and exists(select 1 from private.revision_validation v join private.revision_storage s using(revision_id,generation)
  where v.revision_id=OLD.revision_id and v.generation=OLD.generation and v.status='complete') then raise exception 'Certificazione sigillata.' using errcode='23514'; end if;
 return case when TG_OP='DELETE' then OLD else NEW end;
end $$;
create trigger qs_cert_record_guard before insert or update or delete on private.certification_progress for each row execute function private.qs_cert_record_guard();
create trigger qs_cert_record_guard before insert or update or delete on private.publication_receipts for each row execute function private.qs_cert_record_guard();

do $$ declare r regprocedure; begin
 for r in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where
  (n.nspname='private' and p.proname in ('qs_publication_intent','qs_cert_header','qs_cert_slots','qs_cert_begin','qs_cert_page','qs_cert_error','qs_cert_attest','qs_publish','qs_cert_record_guard')) or
  (n.nspname='public' and p.proname in ('qs_begin_validation','qs_validate_page','qs_publish','qs_recover')) loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',r);
 end loop;
end $$;
grant execute on function public.qs_begin_validation(jsonb),public.qs_publish(jsonb),public.qs_recover(jsonb) to authenticated;
grant execute on function public.qs_validate_page(jsonb) to service_role;

create function private.qs_family_changed() returns trigger
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare target uuid;
begin
 perform 1 from public.quiz_editions e where e.quiz_id in (select n.id from qs_new n join qs_old o using(id)
  where row(n.slug,n.title,n.description,n.level,n.primary_category) is distinct from row(o.slug,o.title,o.description,o.level,o.primary_category)) order by e.id for update;
 for target in select r.id from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join private.revision_storage s on s.revision_id=r.id
  join qs_new n on n.id=e.quiz_id join qs_old o on o.id=n.id where r.status='draft' and
  row(n.slug,n.title,n.description,n.level,n.primary_category) is distinct from row(o.slug,o.title,o.description,o.level,o.primary_category) order by r.id loop
  perform private.qs_lock_revision(target);perform private.qs_invalidate(target);
 end loop;
 return null;
end $$;
revoke all on function private.qs_family_changed() from public,anon,authenticated,service_role;
create trigger qs_family_changed after update on public.quizzes referencing old table as qs_old new table as qs_new for each statement execute function private.qs_family_changed();

-- Protected bounded audit/status read; it cannot certify, publish or expose keys.
create function public.qs_validation_status(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target uuid; g bigint;
 after_error bigint; run private.revision_validation; progress private.certification_progress;
 errors jsonb:='[]'; item record; more boolean:=false; last_error bigint:=after_error;
begin
 perform private.qs_admin();
 target:=(input->>'revisionId')::uuid;g:=(input->>'generation')::bigint;after_error:=coalesce((input->>'after')::bigint,0);
 if input is null or target is null or g is null or after_error<0 or octet_length(input::text)>16384 or input-array['revisionId','generation','after']<>'{}' then
  raise exception 'Richiesta di stato non valida.' using errcode='22023'; end if;
 select * into run from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1';
 if not found then raise exception 'Certificazione non disponibile.' using errcode='P0002'; end if;
 select * into progress from private.certification_progress where revision_id=target and generation=g;
 for item in select error_number,field_path,message from private.revision_validation_errors
   where revision_id=target and generation=g and rule_version='question-storage-v1' and error_number>after_error order by error_number limit 101 loop
  if jsonb_array_length(errors)>=100 or octet_length((errors||jsonb_build_array(to_jsonb(item)))::text)>120000 then more:=true;exit;end if;
  errors:=errors||jsonb_build_array(to_jsonb(item));last_error:=item.error_number;
 end loop;
 return jsonb_build_object('revisionId',target,'generation',g,'status',run.status,'phase',progress.phase,'step',progress.step,
  'checkedCount',run.checked_count,'errorCount',run.error_count,'errors',errors,'after',case when more then last_error end,
  'publishedAt',(select published_at from private.publication_receipts where revision_id=target and generation=g));
end $$;
revoke all on function public.qs_validation_status(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_validation_status(jsonb) to authenticated;
