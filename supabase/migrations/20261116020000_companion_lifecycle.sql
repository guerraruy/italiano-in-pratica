-- S-QS-08A: dormant companion lifecycle. No data population, backend activation or historical FK change.
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Transient authority: only checked private routines may insert; never a caller GUC.
create table private.lifecycle_intents (
 transaction_id xid8 not null, edition_id uuid not null, actor_id uuid not null,
 operation text not null check(operation in ('delete','unpublish','archive')),
 old_pointer uuid, old_visibility text not null, new_visibility text,
 fingerprint text, primary key(transaction_id,edition_id)
);
alter table private.lifecycle_intents enable row level security;
revoke all on private.lifecycle_intents from public,anon,authenticated,service_role;

alter table private.draft_copy_jobs add column allocation_source_group_id uuid,
 add column allocation_request_hash bytea check(octet_length(allocation_request_hash)=32),
 add constraint qs_allocation_identity check((allocation_source_group_id is null)=(allocation_request_hash is null));
-- Protected audit identity survives source deletion, deliberately not a source FK.
create unique index qs_allocation_operation_idx on private.draft_copy_jobs(allocation_source_group_id,operation_id)
 where allocation_source_group_id is not null;

create function private.qs_deleting(target uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select coalesce(private.is_admin(),false) and exists(select 1 from private.lifecycle_intents
 where transaction_id=pg_current_xact_id() and edition_id=target and actor_id=auth.uid() and operation='delete');
$$;
create function private.qs_deleting_revision(target uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select coalesce((select private.qs_deleting(edition_id) from public.edition_revisions where id=target),false);
$$;
create function private.qs_detaching(source uuid, destination uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select private.qs_deleting_revision(source) and exists(select 1 from private.draft_copy_jobs j
 join public.edition_revisions r on r.id=source
 where j.revision_id=destination and j.edition_id<>r.edition_id and j.state='complete'
 and j.phase='complete' and j.completed_at is not null and j.source_revision_id=source);
$$;
create function private.qs_assert_source_idle(target uuid) returns void
language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
begin
 if exists(select 1 from private.draft_copy_jobs j where j.source_revision_id=target and j.state='copying') then
  raise exception 'La revisione è origine di una copia in corso. Completa la copia prima di continuare.' using errcode='55006';
 end if;
end $$;
create function private.qs_active_copies(target uuid) returns bigint
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
 select count(*) from private.revision_storage s join public.edition_revisions r on r.id=s.source_revision_id
 left join private.draft_copy_jobs j on j.revision_id=s.revision_id
 where r.edition_id=target and s.edition_id<>target
 and (j.state='copying' or (j.revision_id is null and s.state='copying'));
$$;

-- Fixed-size aggregate state; ordered input and one statement snapshot. No bank JSON accumulator.
create function private.qs_lifecycle_fold(state bytea, item jsonb) returns bytea
language sql immutable set search_path='' as $$ select sha256(state||sha256(convert_to(private.qs_canonical(item),'UTF8'))); $$;
create aggregate private.qs_lifecycle_digest(jsonb) (sfunc=private.qs_lifecycle_fold,stype=bytea,initcond='\x');

create or replace function private.group_deletion_state(group_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 with records as (
 select 'group' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.quiz_editions t where t.id=$1
 union all
 select 'family' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.quizzes t where t.id=(select quiz_id from public.quiz_editions where id=$1)
 union all
 select 'revisions' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.edition_revisions t where t.edition_id=$1
 union all
 select 'questions' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.revision_questions t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'keys' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.revision_answer_keys t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'attempts' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.attempts t where t.edition_id=$1
 union all
 select 'answers' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.attempt_answers t where t.attempt_id in (select id from public.attempts where edition_id=$1)
 union all
 select 'metadata' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from public.edition_lifecycle_metadata t where t.edition_id=$1 or t.copied_from_revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_storage' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_storage t where t.edition_id=$1 or t.source_revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'draft_copy_jobs' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.draft_copy_jobs t where t.edition_id=$1 or t.source_revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'question_versions' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.question_versions t where t.edition_id=$1
 union all
 select 'question_version_keys' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.question_version_keys t where t.edition_id=$1
 union all
 select 'import_batches' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.import_batches t where t.edition_id=$1
 union all
 select 'revision_question_memberships' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_question_memberships t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_filter_definitions' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_filter_definitions t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_filter_values' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_filter_values t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_summaries' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_summaries t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_inventory' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_inventory t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_slot_counts' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_slot_counts t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_validation' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_validation t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'revision_validation_errors' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.revision_validation_errors t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'certification_progress' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.certification_progress t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'certification_pages' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.certification_pages t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 union all
 select 'publication_receipts' kind,private.qs_hash(private.qs_canonical(to_jsonb(t))) row_hash from private.publication_receipts t where t.revision_id in (select id from public.edition_revisions where edition_id=$1)
 ), digest as (select encode(private.qs_lifecycle_digest(jsonb_build_array(kind,encode(row_hash,'hex')) order by kind collate "C",row_hash),'hex') hash from records),
 selected as (select coalesce(e.active_revision_id,(select r.id from public.edition_revisions r where r.edition_id=e.id order by r.number desc limit 1)) id from public.quiz_editions e where e.id=$1),
 logical as (
 select q.revision_id,q.question_id from public.revision_questions q join public.edition_revisions r on r.id=q.revision_id
 left join private.revision_storage s on s.revision_id=r.id where r.edition_id=$1 and coalesce(s.backend,'legacy')='legacy'
 union all
 select m.revision_id,m.question_id from private.revision_question_memberships m join private.revision_storage s using(revision_id)
 where s.edition_id=$1 and s.backend='versions'
 ), copies as (
 select edition_id from public.edition_lifecycle_metadata where copied_from_revision_id in(select id from public.edition_revisions where edition_id=$1)
 union select edition_id from private.revision_storage where source_revision_id in(select id from public.edition_revisions where edition_id=$1)
 union select edition_id from private.draft_copy_jobs where source_revision_id in(select id from public.edition_revisions where edition_id=$1)
 )
 select jsonb_build_object('id',e.id,'number',e.number,'displayName',e.display_name,'quizTitle',q.title,
 'title',(select title from public.edition_revisions where id=(select id from selected)),'slug',q.slug,'category',q.primary_category,
 'published',e.visibility='published','revisionCount',(select count(*) from public.edition_revisions where edition_id=$1),
 'questionRecords',(select count(*) from logical),'currentQuestions',(select count(*) from logical where revision_id=(select id from selected)),
 'attemptCount',(select count(*) from public.attempts where edition_id=$1),
 'answerCount',(select count(*) from public.attempt_answers a join public.attempts t on t.id=a.attempt_id where t.edition_id=$1),
 'copyCount',(select count(*) from copies where edition_id<>$1),
 'physicalVersions',(select count(*) from private.question_versions where edition_id=$1),
 'physicalKeys',(select count(*) from private.question_version_keys where edition_id=$1),
 'activeCopies',private.qs_active_copies($1),'fingerprint',(select hash from digest))
 from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where e.id=$1;
$$;
create or replace function public.preview_quiz_group_deletion(group_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare result jsonb;
begin
 if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
 result:=private.group_deletion_state(group_id);
 if result is null then raise exception 'Gruppo non disponibile.' using errcode='P0002'; end if;
 return result;
end $$;

create or replace function private.qs_immutable() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if TG_OP='DELETE' then
    if TG_TABLE_NAME in ('question_versions','question_version_keys') then
      if private.qs_deleting(OLD.edition_id) then return OLD; end if;
    elsif TG_TABLE_NAME='certification_pages' and private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
  end if;
  raise exception 'Contenuto immutabile: crea una nuova versione.' using errcode='23514';
end;
$$;

create or replace function private.qs_child_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; v private.question_versions; definition private.revision_filter_definitions;
begin
  if TG_OP='DELETE' and private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
  perform private.qs_assert_source_idle(case when TG_OP='DELETE' then OLD.revision_id else NEW.revision_id end);
  if TG_OP='DELETE' then target:=OLD.revision_id; else target:=NEW.revision_id; end if;
  if TG_OP='UPDATE' and NEW.revision_id is distinct from OLD.revision_id then
    raise exception 'La revisione non può cambiare.' using errcode='23514';
  end if;
  perform private.qs_lock_revision(target);
  if exists(select 1 from public.edition_revisions where id=target and status='published') then
    raise exception 'Contenuto della revisione pubblicata immutabile.' using errcode='23514';
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  if TG_TABLE_NAME='revision_question_memberships' then
    if TG_OP='UPDATE' and row(NEW.edition_id,NEW.question_id) is distinct from row(OLD.edition_id,OLD.question_id) then
      raise exception 'Identità della domanda non modificabile.' using errcode='23514';
    end if;
    select * into v from private.question_versions where version_id=NEW.version_id;
    if not found or row(NEW.edition_id,NEW.question_id,NEW.type) is distinct from row(v.edition_id,v.question_id,v.type) or
      row(NEW.category,NEW.verb,NEW.tense,NEW.polarity,NEW.person,NEW.pronoun_variant,NEW.subtopic) is distinct from
      row(v.metadata->>'category',v.metadata->>'verb',v.metadata->>'tense',v.metadata->>'polarity',v.metadata->>'person',v.metadata->>'pronounVariant',v.metadata->>'subtopic') then
      raise exception 'Identità o dimensioni incompatibili con la versione.' using errcode='23514';
    end if;
    NEW.category:=v.metadata->>'category'; NEW.verb:=v.metadata->>'verb'; NEW.tense:=v.metadata->>'tense';
    NEW.polarity:=v.metadata->>'polarity'; NEW.person:=v.metadata->>'person';
    NEW.pronoun_variant:=v.metadata->>'pronounVariant'; NEW.subtopic:=v.metadata->>'subtopic';
  elsif TG_TABLE_NAME='revision_filter_values' then
    select * into definition from private.revision_filter_definitions where revision_id=target and filter_key=NEW.filter_key;
    if NEW.display_label is not null and (NEW.filter_key<>'subtopic' or definition.labels_present is distinct from true) then
      raise exception 'Etichetta non ammessa per questo filtro.' using errcode='23514';
    end if;
    if TG_OP='UPDATE' and row(NEW.filter_key,NEW.value) is distinct from row(OLD.filter_key,OLD.value) then
      raise exception 'Sostituisci il valore tramite rimozione e inserimento.' using errcode='23514';
    end if;
    if NEW.filter_key='subtopic' and (length(NEW.value)>120 or NEW.value collate "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$') or
      NEW.filter_key='person' and NEW.value not in ('io','tu','lui/lei','noi','voi','loro','Lei') or
      NEW.filter_key='polarity' and NEW.value not in ('affirmative','negative') or
      NEW.filter_key='pronounVariant' and NEW.value not in ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine','loro') then
      raise exception 'Valore del filtro non valido.' using errcode='23514';
    end if;
    if NEW.value_hash is not null and NEW.value_hash is distinct from private.qs_hash(NEW.value) then
      raise exception 'Impronta del valore non valida.' using errcode='23514';
    end if;
    NEW.value_hash:=private.qs_hash(NEW.value);
    if exists(select 1 from private.revision_filter_values f where f.revision_id=target and f.filter_key=NEW.filter_key
      and f.value_hash=NEW.value_hash and f.value is distinct from NEW.value) then
      raise exception 'Collisione del valore del filtro.' using errcode='23514';
    end if;
  elsif TG_TABLE_NAME='revision_filter_definitions' then
    if TG_OP='UPDATE' and (NEW.filter_key is distinct from OLD.filter_key or (not NEW.labels_present and exists(
      select 1 from private.revision_filter_values f where f.revision_id=target and f.filter_key=NEW.filter_key and f.display_label is not null))) then
      raise exception 'Dichiarazione incompatibile con le etichette.' using errcode='23514';
    end if;
  end if;
  return NEW;
end;
$$;

create or replace function private.qs_derived_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare fingerprint bytea; generation_now bigint; item jsonb;
begin
  if TG_OP='DELETE' and private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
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

create or replace function private.qs_receipt_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if TG_OP='DELETE' and private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
  if TG_OP='UPDATE' and NEW.actor_id is null and OLD.actor_id is not null and
    (to_jsonb(NEW)-'actor_id')=(to_jsonb(OLD)-'actor_id') and not exists(select 1 from public.profiles where id=OLD.actor_id) then return NEW; end if;
  if TG_OP<>'INSERT' then raise exception 'Registro delle operazioni immutabile.' using errcode='23514'; end if;
  perform private.qs_lock_revision(NEW.revision_id);
  if not exists(select 1 from private.revision_storage where revision_id=NEW.revision_id and edition_id=NEW.edition_id and generation=NEW.result_generation) then
    raise exception 'Generazione della ricevuta non valida.' using errcode='40001';
  end if;
  return NEW;
end;
$$;

create or replace function private.qs_cert_record_guard() returns trigger
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
begin
  if TG_OP='DELETE' and private.qs_deleting_revision(OLD.revision_id) then return OLD; end if;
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
  if TG_OP='DELETE' and private.qs_deleting(OLD.edition_id) then return OLD; end if;
  if TG_OP='UPDATE' then perform private.qs_assert_source_idle(OLD.id); end if;
  if TG_OP='DELETE' then
    if exists(select 1 from private.revision_storage s left join private.draft_copy_jobs j on j.revision_id=s.revision_id where s.source_revision_id=OLD.id and s.state='copying' and j.state is distinct from 'complete') then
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

create or replace function private.qs_changed_statement() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
begin
  if TG_OP='INSERT' then
    for target in select distinct revision_id from qs_new order by revision_id loop if not private.qs_deleting_revision(target) then perform private.qs_invalidate(target); end if; end loop;
  elsif TG_OP='DELETE' then
    for target in select distinct revision_id from qs_old order by revision_id loop if not private.qs_deleting_revision(target) then perform private.qs_invalidate(target); end if; end loop;
  else
    for target in select distinct revision_id from (
      (select * from qs_new except select * from qs_old) union (select * from qs_old except select * from qs_new)
    ) changes order by revision_id loop if not private.qs_deleting_revision(target) then perform private.qs_invalidate(target); end if; end loop;
  end if;
  return null;
end;
$$;

create function private.qs_copy_identity_guard() returns trigger
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
begin
 if TG_OP='DELETE' then
  if private.qs_deleting(OLD.edition_id) then return OLD; end if;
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
create trigger qs_copy_identity_guard before update or delete on private.draft_copy_jobs for each row execute function private.qs_copy_identity_guard();

create or replace function private.qs_pointer_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
 if TG_OP='UPDATE' and row(NEW.active_revision_id,NEW.visibility) is distinct from row(OLD.active_revision_id,OLD.visibility) then
  if private.qs_deleting(OLD.id) and NEW.active_revision_id is null and NEW.visibility='unpublished' then return NEW; end if;
  if NEW.active_revision_id is not distinct from OLD.active_revision_id and exists(select 1 from private.lifecycle_intents i
   where i.transaction_id=pg_current_xact_id() and i.edition_id=OLD.id and i.actor_id=auth.uid() and private.is_admin()
   and i.old_pointer is not distinct from OLD.active_revision_id and i.old_visibility=OLD.visibility and i.new_visibility=NEW.visibility
   and ((i.operation='unpublish' and OLD.visibility='published' and NEW.visibility='unpublished') or
        (i.operation='archive' and OLD.visibility<>'archived' and NEW.visibility='archived'))) then return NEW; end if;
  if exists(select 1 from private.revision_storage where revision_id=OLD.active_revision_id and backend='versions')
   and (NEW.active_revision_id is null or NEW.visibility<>'published' or
    (NEW.active_revision_id is distinct from OLD.active_revision_id and not exists(
      select 1 from private.revision_storage where revision_id=NEW.active_revision_id and backend='versions'))) then
   raise exception 'Intento di gestione richiesto.' using errcode='42501'; end if;
 end if;
 if NEW.active_revision_id is not null and exists(select 1 from private.revision_storage where revision_id=NEW.active_revision_id and backend='versions') then
  if TG_OP='INSERT' or row(NEW.active_revision_id,NEW.visibility) is distinct from row(OLD.active_revision_id,OLD.visibility) then
   if not private.qs_publication_intent(NEW.active_revision_id) or not exists(select 1 from private.publication_receipts where revision_id=NEW.active_revision_id and expected_pointer is not distinct from OLD.active_revision_id) then
    raise exception 'Pubblicazione certificata richiesta.' using errcode='23514'; end if;
  end if;
 end if;
 return NEW;
end $$;

-- Same row lock order as copy/import/publication. External destinations are locked before revisions.
create function private.qs_delete_group(target uuid, expected_fingerprint text, confirmation text, legacy_only boolean default false) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare actor uuid; state jsonb; prior_context text; locked_groups uuid[];
begin
 actor:=private.qs_admin();
 if target is null or confirmation is distinct from 'ELIMINA' or expected_fingerprint is null or expected_fingerprint !~ '^[a-f0-9]{64}$' then
  raise exception 'Conferma non valida.' using errcode='22023'; end if;
 select array_agg(id order by id) into locked_groups from (select target id
  union select edition_id from public.edition_lifecycle_metadata where copied_from_revision_id in(select id from public.edition_revisions where edition_id=target)
  union select edition_id from private.revision_storage where source_revision_id in(select id from public.edition_revisions where edition_id=target)
  union select edition_id from private.draft_copy_jobs where source_revision_id in(select id from public.edition_revisions where edition_id=target)) affected;
 perform q.id from public.quizzes q where q.id in(select quiz_id from public.quiz_editions where id=any(locked_groups)) order by q.id for share;
 perform e.id from public.quiz_editions e where e.id=any(locked_groups) order by e.id for update;
 if exists(select 1 from (select target id
  union select edition_id from public.edition_lifecycle_metadata where copied_from_revision_id in(select id from public.edition_revisions where edition_id=target)
  union select edition_id from private.revision_storage where source_revision_id in(select id from public.edition_revisions where edition_id=target)
  union select edition_id from private.draft_copy_jobs where source_revision_id in(select id from public.edition_revisions where edition_id=target)) live where not(live.id=any(locked_groups))) then
  raise exception 'Le copie del gruppo sono cambiate. Riapri la conferma.' using errcode='40001'; end if;
 perform r.id from public.edition_revisions r where r.edition_id=target or r.id in (
  select revision_id from private.revision_storage where source_revision_id in(select id from public.edition_revisions where edition_id=target)) order by r.id for update;
 -- Original writers need the same parents; explicit child locks cover updates to existing rows.
 perform c.question_id from public.revision_questions c join public.edition_revisions r on r.id=c.revision_id where r.edition_id=target order by c.revision_id,c.question_id for update of c;
 perform k.question_id from public.revision_answer_keys k join public.edition_revisions r on r.id=k.revision_id where r.edition_id=target order by k.revision_id,k.question_id for update of k;
 perform a.id from public.attempts a where a.edition_id=target order by a.id for update;
 perform a.question_id from public.attempt_answers a join public.attempts t on t.id=a.attempt_id where t.edition_id=target order by a.attempt_id,a.question_id for update of a;
 perform m.edition_id from public.edition_lifecycle_metadata m where m.edition_id=target or m.copied_from_revision_id in(select id from public.edition_revisions where edition_id=target) order by m.edition_id for update;
 perform j.revision_id from private.draft_copy_jobs j where j.edition_id=target or j.source_revision_id in(select id from public.edition_revisions where edition_id=target) order by j.revision_id for update;
 actor:=private.qs_admin();
 if legacy_only and (exists(select 1 from private.revision_storage where edition_id=target) or exists(select 1 from private.question_versions where edition_id=target)) then
  raise exception 'Gestione del nuovo archivio non ancora abilitata.' using errcode='55000'; end if;
 state:=private.group_deletion_state(target);
 if state is null or state->>'fingerprint' is distinct from expected_fingerprint then
  raise exception 'Il gruppo è cambiato. Riapri la conferma.' using errcode='P0002'; end if;
 if (state->>'activeCopies')::bigint>0 then
  raise exception 'Il gruppo è origine di una copia in corso. Completa la copia prima di eliminarlo.' using errcode='55006'; end if;
 insert into private.lifecycle_intents values(pg_current_xact_id(),target,actor,'delete',
  (select active_revision_id from public.quiz_editions where id=target),(select visibility from public.quiz_editions where id=target),null,expected_fingerprint);
 prior_context:=current_setting('app.deleting_group',true);
 -- Existing owner-invoker legacy guards still require their established context.
 perform set_config('app.deleting_group',target::text,true);
 delete from public.attempt_answers where attempt_id in(select id from public.attempts where edition_id=target);
 delete from public.attempts where edition_id=target;
 -- Registry first: job still proves completed-copy detachment. Neither changes generation/certification.
 update private.revision_storage set source_revision_id=null where edition_id<>target and source_revision_id in(select id from public.edition_revisions where edition_id=target);
 update private.draft_copy_jobs set source_revision_id=null where edition_id<>target and source_revision_id in(select id from public.edition_revisions where edition_id=target);
 update public.edition_lifecycle_metadata set copied_from_revision_id=null where edition_id<>target and copied_from_revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.import_batches where edition_id=target;
 delete from private.draft_copy_jobs where edition_id=target;
 delete from private.publication_receipts where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.certification_pages where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.certification_progress where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_validation_errors where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_validation where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_summaries where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_inventory where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_slot_counts where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_filter_values where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_filter_definitions where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from private.revision_question_memberships where edition_id=target;
 delete from private.revision_storage where edition_id=target;
 delete from private.question_version_keys where edition_id=target;
 delete from private.question_versions where edition_id=target;
 delete from public.revision_answer_keys where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from public.revision_questions where revision_id in(select id from public.edition_revisions where edition_id=target);
 delete from public.edition_lifecycle_metadata where edition_id=target;
 update public.quiz_editions set active_revision_id=null,visibility='unpublished' where id=target;
 delete from public.edition_revisions where edition_id=target;
 delete from public.quiz_editions where id=target;
 perform set_config('app.deleting_group',coalesce(prior_context,''),true);
 delete from private.lifecycle_intents where transaction_id=pg_current_xact_id() and edition_id=target;
 return target;
end $$;

-- Operational companion mutations stay closed. Legacy-only deletion uses the same checked engine.
create or replace function public.delete_quiz_group(group_id uuid, expected_fingerprint text, confirmation text) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
begin
 perform private.qs_admin();
 return private.qs_delete_group(group_id,expected_fingerprint,confirmation,true);
end $$;

create function private.qs_manage_group(input jsonb) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare actor uuid; target uuid:=(input->>'groupId')::uuid; op text:=input->>'operation'; e public.quiz_editions; r record;
begin
 actor:=private.qs_admin();
 if input is null or octet_length(input::text)>16384 or target is null or op not in ('unpublish','archive') or op is null
 or input-array['groupId','operation','version','activeRevisionId']<>'{}' then raise exception 'Richiesta non valida.' using errcode='22023'; end if;
 perform private.qs_lock_group(target);
 select * into e from public.quiz_editions where id=target;
 for r in select id from public.edition_revisions where edition_id=target order by id for update loop
  perform private.qs_assert_source_idle(r.id);
 end loop;
 actor:=private.qs_admin();
 if e.id is null or e.updated_at is distinct from (input->>'version')::timestamptz or e.active_revision_id is distinct from (input->>'activeRevisionId')::uuid
 or e.visibility='archived' or (op='unpublish' and e.visibility<>'published') then
  raise exception 'Il gruppo è cambiato. Riapri la gestione.' using errcode='40001'; end if;
 insert into private.lifecycle_intents values(pg_current_xact_id(),target,actor,op,e.active_revision_id,e.visibility,case when op='archive' then 'archived' else 'unpublished' end,null);
 update public.quiz_editions set visibility=case when op='archive' then 'archived' else 'unpublished' end,
 updated_at=greatest(clock_timestamp(),e.updated_at+interval '1 microsecond') where id=target;
 insert into public.edition_lifecycle_metadata(edition_id,lifecycle_by) values(target,actor)
 on conflict(edition_id) do update set lifecycle_by=actor;
 delete from private.lifecycle_intents where transaction_id=pg_current_xact_id() and edition_id=target;
 return target;
end $$;

create function private.qs_allocate_group(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare actor uuid; source_group uuid:=(input->>'groupId')::uuid; op uuid:=(input->>'operationId')::uuid;
 intent_hash bytea:=private.qs_hash(private.qs_canonical(input)); e public.quiz_editions; source public.edition_revisions;
 j private.draft_copy_jobs; destination uuid; result jsonb; n integer:=(input->>'number')::integer;
begin
 actor:=private.qs_admin();
 if input is null or octet_length(input::text)>16384 or source_group is null or op is null or n is null or n<=0
 or length(btrim(input->>'title')) not between 1 and 200 or input->>'title' is null
 or input-array['groupId','operationId','version','activeRevisionId','number','title']<>'{}' then
  raise exception 'Richiesta non valida.' using errcode='22023'; end if;
 -- Allocation replay is independent of the source still existing/current; only original actor/intent can recover it.
 select * into j from private.draft_copy_jobs where allocation_source_group_id=source_group and operation_id=op;
 if found then
  if j.actor_id is distinct from actor or j.allocation_request_hash<>intent_hash then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('groupId',j.edition_id,'revisionId',j.revision_id,'state',j.state,'step',j.step,'generation',j.target_generation,'replayed',true);
 end if;
 perform q.id from public.quizzes q join public.quiz_editions g on g.quiz_id=q.id where g.id=source_group for update of q;
 perform private.qs_lock_group(source_group);
 actor:=private.qs_admin();
 select * into j from private.draft_copy_jobs where allocation_source_group_id=source_group and operation_id=op;
 if found then
  if j.actor_id is distinct from actor or j.allocation_request_hash<>intent_hash then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('groupId',j.edition_id,'revisionId',j.revision_id,'state',j.state,'step',j.step,'generation',j.target_generation,'replayed',true);
 end if;
 select * into e from public.quiz_editions where id=source_group;
 if e.id is null or e.active_revision_id is null or e.updated_at is distinct from (input->>'version')::timestamptz
 or e.active_revision_id is distinct from (input->>'activeRevisionId')::uuid then raise exception 'Il gruppo è cambiato.' using errcode='40001'; end if;
 select * into source from public.edition_revisions where id=e.active_revision_id and status='published' for update;
 if not found then raise exception 'Origine non disponibile.' using errcode='40001'; end if;
 insert into public.quiz_editions(quiz_id,number) values(e.quiz_id,n) returning id into destination;
 insert into public.edition_lifecycle_metadata(edition_id,copied_from_revision_id,lifecycle_by) values(destination,source.id,actor);
 result:=private.qs_import_begin(jsonb_build_object('groupId',destination,'sourceId',source.id,'activeRevisionId',null,'operationId',op));
 update public.edition_revisions set title=btrim(input->>'title'),schema_version=source.schema_version,
 import_origin=source.import_origin,import_fingerprint=source.import_fingerprint where id=(result->>'revisionId')::uuid;
 update private.draft_copy_jobs set allocation_source_group_id=source_group,allocation_request_hash=intent_hash where revision_id=(result->>'revisionId')::uuid;
 -- Header customization advances generation before the first copy page.
 update private.draft_copy_jobs set target_generation=(select generation from private.revision_storage where revision_id=(result->>'revisionId')::uuid) where revision_id=(result->>'revisionId')::uuid;
 return result||jsonb_build_object('groupId',destination,'generation',(select generation from private.revision_storage where revision_id=(result->>'revisionId')::uuid));
end $$;

-- Actor-scoped lost-allocation-response recovery, including a legitimately deleted source.
create function private.qs_allocation_status(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare actor uuid; j private.draft_copy_jobs;
begin
 actor:=private.qs_admin();
 if input is null or octet_length(input::text)>16384 or input-array['groupId','operationId']<>'{}'
 or input->>'groupId' is null or input->>'operationId' is null then raise exception 'Richiesta non valida.' using errcode='22023'; end if;
 select * into j from private.draft_copy_jobs where allocation_source_group_id=(input->>'groupId')::uuid
 and operation_id=(input->>'operationId')::uuid and actor_id=actor;
 if not found then return null; end if;
 return jsonb_build_object('groupId',j.edition_id,'revisionId',j.revision_id,'state',j.state,'step',j.step,
 'generation',(select generation from private.revision_storage where revision_id=j.revision_id),'replayed',true);
end $$;

create function public.qs_group_has_companions(target uuid) returns boolean
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
begin
 perform private.qs_admin();
 return exists(select 1 from private.revision_storage where edition_id=target) or exists(select 1 from private.question_versions where edition_id=target);
end $$;
revoke all on function public.qs_group_has_companions(uuid) from public,anon,authenticated,service_role;
grant execute on function public.qs_group_has_companions(uuid) to authenticated;
create or replace function public.manage_quiz_edition(edition_id uuid, expected_version timestamptz,
  expected_active_revision uuid, operation text, new_number integer default null, new_title text default null)
returns uuid language plpgsql security invoker set search_path='' set statement_timeout='60s' as $$
declare
  family_id uuid;
  edition public.quiz_editions;
  source public.edition_revisions;
  destination uuid;
  revision uuid;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if public.qs_group_has_companions(edition_id) then
    raise exception 'Gestione del nuovo archivio non ancora abilitata.' using errcode='55000'; end if;
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  if operation not in ('copy','unpublish','archive') or operation is null
    or (operation='copy' and (new_number is null or new_number<=0 or new_title is null or length(btrim(new_title))=0 or length(new_title)>200))
    or (operation<>'copy' and (new_number is not null or new_title is not null)) then
    raise exception 'Richiesta non valida.' using errcode='22023';
  end if;
  -- Same parent order as import/correction/publication. Exclusive family lock
  -- serializes new-edition number allocation with imports and other copies.
  select q.id into family_id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    where e.id=edition_id for update of q;
  select * into edition from public.quiz_editions e where e.id=edition_id for update;
  if not found or expected_version is null or edition.updated_at is distinct from expected_version
    or edition.active_revision_id is distinct from expected_active_revision then
    raise exception 'La versione è cambiata. Riapri la gestione.' using errcode='P0002';
  end if;
  if operation='copy' then
    select * into source from public.edition_revisions r where r.id=edition.active_revision_id and r.status='published' for share;
    if not found then raise exception 'Nessuna revisione pubblicata da copiare.' using errcode='P0002'; end if;
    insert into public.quiz_editions(quiz_id,number) values(family_id,new_number) returning id into destination;
    insert into public.edition_lifecycle_metadata(edition_id,copied_from_revision_id,lifecycle_by)
      values(destination,source.id,auth.uid());
    insert into public.edition_revisions(edition_id,number,schema_version,title,settings,filters,import_origin,import_fingerprint,edited_by)
      values(destination,1,source.schema_version,new_title,source.settings,source.filters,source.import_origin,source.import_fingerprint,auth.uid()) returning id into revision;
    insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
      select revision,question_id,position,type,prompt,metadata,options from public.revision_questions where revision_id=source.id;
    insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
      select revision,question_id,type,correct_option_id,accepted_answers,explanation from public.revision_answer_keys where revision_id=source.id;
    return revision;
  end if;
  if edition.visibility='archived' or (operation='unpublish' and edition.visibility<>'published') then
    raise exception 'La versione non è disponibile per questa operazione.' using errcode='P0002';
  end if;
  update public.quiz_editions e set visibility=case operation when 'archive' then 'archived' else 'unpublished' end,
    updated_at=greatest(clock_timestamp(),edition.updated_at+interval '1 microsecond') where e.id=edition.id;
  insert into public.edition_lifecycle_metadata(edition_id,lifecycle_by) values(edition.id,auth.uid())
    on conflict on constraint edition_lifecycle_metadata_pkey do update set lifecycle_by=auth.uid();
  -- Keep the active pointer, every snapshot/key and all attempt references.
  return edition.id;
end;
$$;

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and (left(p.proname,3)='qs_' or p.proname='group_deletion_state') and p.prokind='f' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $$;
revoke all on function private.qs_lifecycle_digest(jsonb) from public,anon,authenticated,service_role;
