-- S-QS-03 operational helpers. NOT a migration. Disposable owner installation only.
-- Install in one transaction. No application role receives any new privilege.
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$ begin
 if to_regclass('private.publication_receipts') is not null then
  raise exception 'Installer precedente: conserva le protezioni S-QS-07.' using errcode='55000';
 end if;
end $$;


create or replace function private.qs_bf_owner() returns boolean
language sql stable set search_path='' as $$
  select session_user=pg_get_userbyid(relowner)
    and current_setting('role') in ('none',pg_get_userbyid(relowner))
  from pg_class where oid='private.revision_storage'::regclass;
$$;

create or replace function private.qs_bf_document(target uuid, item text) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,'metadata',q.metadata)
    || case when q.options is null then '{}'::jsonb else jsonb_build_object('options',q.options) end
    || case when k.correct_option_id is null then '{}'::jsonb else jsonb_build_object('correctOptionId',k.correct_option_id) end
    || case when k.accepted_answers is null then '{}'::jsonb else jsonb_build_object('acceptedAnswers',k.accepted_answers) end
    || case when k.explanation is null then '{}'::jsonb else jsonb_build_object('explanation',k.explanation) end
  from public.revision_questions q join public.revision_answer_keys k using(revision_id,question_id,type)
  where q.revision_id=target and q.question_id=item;
$$;

-- Read all source rows with bounded memory; do not jsonb_agg a complete bank.
-- Fingerprints include original provenance/lifecycle fields, independently of v1 hashes.
create or replace function private.qs_bf_digest(target uuid) returns bytea
language plpgsql stable set search_path='' set statement_timeout='60s' as $$
declare result bytea; item record;
begin
  select private.qs_hash(private.qs_canonical(jsonb_build_array(to_jsonb(r),to_jsonb(e),to_jsonb(q)))) into result
    from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id
    join public.quizzes q on q.id=e.quiz_id where r.id=target;
  if result is null then raise exception 'Origine mancante.' using errcode='23514'; end if;
  for item in select q.question_id, to_jsonb(q) question, to_jsonb(k) answer
    from public.revision_questions q left join public.revision_answer_keys k using(revision_id,question_id,type)
    where q.revision_id=target order by q.position,q.question_id collate "C" loop
    if item.answer is null then raise exception 'Chiave di origine mancante.' using errcode='23514'; end if;
    result:=sha256(result || convert_to(private.qs_canonical(jsonb_build_array(item.question,item.answer)),'UTF8'));
  end loop;
  if exists(select 1 from public.revision_answer_keys k left join public.revision_questions q using(revision_id,question_id,type)
    where k.revision_id=target and q.question_id is null) then raise exception 'Chiave di origine senza domanda.' using errcode='23514'; end if;
  return result;
end;
$$;

create or replace function private.qs_bf_declarations(target uuid) returns table(kind text, data jsonb)
language sql stable set search_path='' as $$
  with definitions as (
    select f, n-1 position from public.edition_revisions r,
      lateral jsonb_array_elements(r.filters) with ordinality a(f,n) where r.id=target
  ), items as (
    select 'definition'::text kind, position d, -1::bigint p,
      jsonb_build_object('revision_id',target,'filter_key',f->>'key','position',position,
        'label',f->>'label','labels_present',f?'labels') data from definitions
    union all
    select 'value',d.position,a.n-1,
      jsonb_build_object('revision_id',target,'filter_key',f->>'key','position',a.n-1,'value',v,
        'value_hash','\x'||encode(private.qs_hash(v),'hex'),
        'display_label',l.label->>'label','label_position',l.n-1)
      from definitions d cross join lateral jsonb_array_elements_text(f->'values') with ordinality a(v,n)
      left join lateral (select label,n from jsonb_array_elements(coalesce(f->'labels','[]'::jsonb)) with ordinality b(label,n)
        where label->>'value'=v) l on true
  ) select kind,data from items order by d,p;
$$;

-- Exact parity required by the published INSERT exception; no session flag bypass.
create or replace function private.qs_bf_source_match(relation_name text, row_data jsonb) returns boolean
language plpgsql stable set search_path='' as $$
declare target uuid:=(row_data->>'revision_id')::uuid;
begin
  if not private.qs_bf_owner() or not exists(select 1 from private.revision_storage
    where revision_id=target and backend='legacy' and state='copying' and source_digest is not null) then return false; end if;
  if relation_name='revision_question_memberships' then
    return exists(select 1 from public.revision_questions q join public.edition_revisions r on r.id=q.revision_id
      join private.question_versions v on v.version_id=(row_data->>'version_id')::uuid
      where q.revision_id=target and q.question_id=row_data->>'question_id'
        and r.edition_id=(row_data->>'edition_id')::uuid and q.position=(row_data->>'position')::bigint
        and v.edition_id=r.edition_id and v.question_id=q.question_id and v.type=q.type
        and private.qs_question_document(v.version_id)=private.qs_bf_document(target,q.question_id));
  end if;
  return exists(select 1 from private.qs_bf_declarations(target) d where
    d.kind=case relation_name when 'revision_filter_definitions' then 'definition' when 'revision_filter_values' then 'value' end
    and d.data=row_data);
end;
$$;

create or replace function private.qs_bf_assert_equal(target uuid) returns bigint
language plpgsql stable set search_path='' set statement_timeout='60s' as $$
declare item record; stored jsonb; total bigint:=0;
begin
  if not private.qs_bf_owner() then raise exception 'Operazione riservata al proprietario.' using errcode='42501'; end if;
  for item in select q.*,m.version_id,m.position member_position,m.edition_id member_edition,m.type member_type,
    v.content_hash,v.hash_version,r.edition_id source_edition
    from public.revision_questions q join public.edition_revisions r on r.id=q.revision_id
    left join private.revision_question_memberships m using(revision_id,question_id)
    left join private.question_versions v using(version_id) where q.revision_id=target order by q.position loop
    stored:=private.qs_question_document(item.version_id);
    if item.version_id is null or item.position is distinct from item.member_position
      or item.member_edition is distinct from item.source_edition or item.member_type is distinct from item.type
      or stored is distinct from private.qs_bf_document(target,item.question_id)
      or item.hash_version is distinct from 1
      or item.content_hash is distinct from private.qs_hash(private.qs_canonical(stored)) then
      raise exception 'Parità della domanda non verificata.' using errcode='23514';
    end if;
    total:=total+1;
  end loop;
  if total<>(select count(*) from private.revision_question_memberships where revision_id=target)
    or total<>(select count(*) from public.revision_answer_keys where revision_id=target) then
    raise exception 'Appartenenze o chiavi mancanti o aggiuntive.' using errcode='23514'; end if;
  for item in select * from private.qs_bf_declarations(target) loop
    if item.kind='definition' then
      select to_jsonb(d) into stored from private.revision_filter_definitions d
        where d.revision_id=target and d.filter_key=item.data->>'filter_key';
    else
      select to_jsonb(v) into stored from private.revision_filter_values v where v.revision_id=target
        and v.filter_key=item.data->>'filter_key' and v.value=item.data->>'value';
    end if;
    if stored is distinct from item.data then raise exception 'Dichiarazione differente.' using errcode='23514'; end if;
  end loop;
  if (select count(*) from private.qs_bf_declarations(target)) <>
    (select count(*) from private.revision_filter_definitions where revision_id=target)+
    (select count(*) from private.revision_filter_values where revision_id=target) then
    raise exception 'Dichiarazioni aggiuntive.' using errcode='23514'; end if;
  if exists(select 1 from public.attempt_answers a left join private.revision_question_memberships m using(revision_id,question_id)
    where a.revision_id=target and m.question_id is null) then
    raise exception 'Riferimento storico mancante.' using errcode='23514'; end if;
  return total;
end;
$$;

create or replace function private.qs_child_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; v private.question_versions; definition private.revision_filter_definitions;
begin
  if TG_OP='DELETE' then target:=OLD.revision_id; else target:=NEW.revision_id; end if;
  if TG_OP='UPDATE' and NEW.revision_id is distinct from OLD.revision_id then
    raise exception 'La revisione non può cambiare.' using errcode='23514';
  end if;
  perform private.qs_lock_revision(target);
  if exists(select 1 from public.edition_revisions where id=target and status='published') and not
    (TG_OP='INSERT' and private.qs_bf_source_match(TG_TABLE_NAME,to_jsonb(NEW))) then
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


create or replace function private.qs_registry_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; fingerprint bytea; total bigint;
begin
  if TG_OP='DELETE' then target:=OLD.revision_id; else target:=NEW.revision_id; end if;
  perform private.qs_lock_revision(target);
  if TG_OP<>'INSERT' then
    if TG_OP='DELETE' and exists(select 1 from public.edition_revisions where id=target and status='published') then
      raise exception 'Registro pubblicato immutabile.' using errcode='23514';
    end if;
    if TG_OP='UPDATE' then
      if row(NEW.revision_id,NEW.edition_id,NEW.backend) is distinct from row(OLD.revision_id,OLD.edition_id,OLD.backend)
        or NEW.generation<OLD.generation then
        raise exception 'Identità, backend o generazione non modificabili.' using errcode='23514';
      end if;
      if OLD.state='copying' and OLD.source_revision_id is not null and NEW.source_revision_id is null then
        raise exception 'Annulla prima la copia in corso.' using errcode='23514';
      end if;
    end if;
  end if;
  -- Only owner-operated exact legacy parity can attest readiness; backend cannot switch.
  if TG_OP='UPDATE' and OLD.backend='legacy' and OLD.state='ready' and NEW.generation>OLD.generation
    and NEW.verified_digest is null and NEW.verified_count is null and NEW.verified_at is null then
    NEW.state:='copying';
  end if;
  if TG_OP<>'DELETE' and NEW.state='ready' then
    if not private.qs_bf_owner() or TG_OP<>'UPDATE' or NEW.backend<>'legacy' then
      raise exception 'Attestazione non autorizzata.' using errcode='42501'; end if;
    fingerprint:=private.qs_bf_digest(target);
    total:=private.qs_bf_assert_equal(target);
    if NEW.source_digest is distinct from fingerprint or NEW.verified_digest is distinct from fingerprint
      or NEW.verified_count is distinct from total or NEW.verified_at is null then
      raise exception 'Attestazione di parità non valida.' using errcode='23514'; end if;
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  if NEW.backend='versions' and exists(select 1 from public.edition_revisions where id=target and
    (status<>'draft' or filters<>'[]'::jsonb)) then
    raise exception 'Il nuovo backend richiede una bozza con dichiarazioni separate.' using errcode='23514';
  end if;
  return NEW;
end;
$$;

create or replace function private.qs_bf_batch(target uuid, expected bytea, row_limit integer default 500, byte_limit integer default 524288)
returns jsonb language plpgsql set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare source public.edition_revisions; registry private.revision_storage; item record; document jsonb;
  version uuid; used integer:=0; bytes integer:=0; size integer; cursor_position bigint; stored jsonb;
begin
  if not private.qs_bf_owner() then raise exception 'Operazione riservata al proprietario.' using errcode='42501'; end if;
  if row_limit is null or row_limit not between 1 and 500 or byte_limit is null or byte_limit not between 1 and 524288 then
    raise exception 'Limiti del lotto non validi.' using errcode='22023'; end if;
  perform private.qs_lock_revision(target);
  select * into strict source from public.edition_revisions where id=target;
  if expected is null or expected is distinct from private.qs_bf_digest(target) then
    raise exception 'Origine modificata: nuova verifica necessaria.' using errcode='40001'; end if;
  select * into registry from private.revision_storage where revision_id=target for update;
  if not found then
    insert into private.revision_storage(revision_id,edition_id,backend,state,source_digest,fork_operation_id,fork_request_hash)
      values(target,source.edition_id,'legacy','copying',expected,target,expected);
    select * into registry from private.revision_storage where revision_id=target;
  end if;
  if registry.backend<>'legacy' or registry.source_digest is distinct from expected or
    registry.fork_operation_id is distinct from target or registry.fork_request_hash is distinct from expected then
    raise exception 'Operazione di copia incompatibile.' using errcode='23514'; end if;
  if registry.state='ready' then
    perform private.qs_bf_assert_equal(target);
    return jsonb_build_object('processed',0,'afterPosition',registry.copy_after_position::text,'complete',true);
  end if;
  cursor_position:=registry.copy_after_position;
  for item in select * from public.revision_questions where revision_id=target
    and (cursor_position is null or position>cursor_position) order by position limit row_limit loop
    document:=private.qs_bf_document(target,item.question_id);
    if document is null then raise exception 'Chiave mancante.' using errcode='23514'; end if;
    size:=octet_length(private.qs_canonical(document));
    if size>2097152 then raise exception 'Domanda oltre il limite.' using errcode='54000'; end if;
    if used>0 and bytes+size>byte_limit then exit; end if;
    version:=private.qs_put_question(source.edition_id,document);
    select to_jsonb(m) into stored from private.revision_question_memberships m where revision_id=target and question_id=item.question_id;
    if found then
      if not private.qs_bf_source_match('revision_question_memberships',stored) or stored->>'version_id'<>version::text then
        raise exception 'Appartenenza differente.' using errcode='23514'; end if;
    else
      insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,
        category,verb,tense,polarity,person,pronoun_variant,subtopic)
      values(target,source.edition_id,item.question_id,version,item.type,item.position,item.metadata->>'category',
        item.metadata->>'verb',item.metadata->>'tense',item.metadata->>'polarity',item.metadata->>'person',
        item.metadata->>'pronounVariant',item.metadata->>'subtopic');
    end if;
    used:=used+1; bytes:=bytes+size; cursor_position:=item.position;
    if bytes>=byte_limit then exit; end if;
  end loop;
  if cursor_position is distinct from registry.copy_after_position then
    update private.revision_storage set copy_after_position=cursor_position where revision_id=target;
  end if;
  if not exists(select 1 from public.revision_questions where revision_id=target and (cursor_position is null or position>cursor_position)) then
    for item in select * from private.qs_bf_declarations(target) loop
      if item.kind='definition' then
        select to_jsonb(d) into stored from private.revision_filter_definitions d
          where revision_id=target and filter_key=item.data->>'filter_key';
      else
        select to_jsonb(v) into stored from private.revision_filter_values v where revision_id=target
          and filter_key=item.data->>'filter_key' and value_hash=private.qs_hash(item.data->>'value');
      end if;
      if found then
        if stored is distinct from item.data then raise exception 'Dichiarazione differente o collisione.' using errcode='23514'; end if;
        continue;
      end if;
      size:=octet_length(private.qs_canonical(item.data));
      if size>2097152 then raise exception 'Dichiarazione oltre il limite.' using errcode='54000'; end if;
      if used>=row_limit or (used>0 and bytes+size>byte_limit) then
        return jsonb_build_object('processed',used,'afterPosition',cursor_position::text,'complete',false);
      end if;
      if item.kind='definition' then
        insert into private.revision_filter_definitions select * from jsonb_populate_record(null::private.revision_filter_definitions,item.data);
      else
        insert into private.revision_filter_values select * from jsonb_populate_record(null::private.revision_filter_values,item.data);
      end if;
      used:=used+1; bytes:=bytes+size;
    end loop;
    perform private.qs_bf_assert_equal(target);
    return jsonb_build_object('processed',used,'afterPosition',cursor_position::text,'complete',true);
  end if;
  return jsonb_build_object('processed',used,'afterPosition',cursor_position::text,'complete',false);
end;
$$;

create or replace function private.qs_bf_finish(target uuid, expected bytea, expected_generation bigint) returns void
language plpgsql set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if not private.qs_bf_owner() then raise exception 'Operazione riservata al proprietario.' using errcode='42501'; end if;
  perform private.qs_lock_revision(target);
  if expected is distinct from private.qs_bf_digest(target) or not exists(select 1 from private.revision_storage where revision_id=target and backend='legacy'
    and generation=expected_generation and source_digest=expected) then
    raise exception 'Copia o generazione non aggiornata.' using errcode='40001'; end if;
  -- Trigger independently proves full parity under these same locks.
  update private.revision_storage set state='ready',verified_digest=expected,
    verified_count=(select count(*) from public.revision_questions where revision_id=target),verified_at=clock_timestamp()
    where revision_id=target and state<>'ready';
  if not found then perform private.qs_bf_assert_equal(target); end if;
end;
$$;

-- An explicit request generation makes a committed page replay a no-op, including declarations.
create or replace function private.qs_bf_page(target uuid, expected bytea, request_generation bigint, row_limit integer default 500, byte_limit integer default 524288)
returns jsonb language plpgsql set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare registry private.revision_storage;
begin
  if not private.qs_bf_owner() then raise exception 'Operazione riservata al proprietario.' using errcode='42501'; end if;
  perform private.qs_lock_revision(target);
  select * into registry from private.revision_storage where revision_id=target for update;
  if request_generation is null or request_generation<0 or request_generation>coalesce(registry.generation,0) then
    raise exception 'Generazione richiesta non valida.' using errcode='40001'; end if;
  if found and registry.generation>request_generation then
    if registry.backend<>'legacy' or registry.source_digest is distinct from expected or expected is distinct from private.qs_bf_digest(target) then
      raise exception 'Origine o operazione modificata.' using errcode='40001'; end if;
    return jsonb_build_object('processed',0,'afterPosition',registry.copy_after_position::text,'complete',registry.state='ready','replayed',true);
  end if;
  return private.qs_bf_batch(target,expected,row_limit,byte_limit);
end;
$$;

do $$
declare routine regprocedure;
begin
  if not private.qs_bf_owner() then raise exception 'Installazione riservata al proprietario.'; end if;
  for routine in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname like 'qs_bf_%' loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',routine);
    if (select proowner from pg_proc where oid=routine::oid)<>(select relowner from pg_class where oid='private.revision_storage'::regclass) then
      raise exception 'Proprietario della funzione non valido.';
    end if;
  end loop;
end;
$$;
