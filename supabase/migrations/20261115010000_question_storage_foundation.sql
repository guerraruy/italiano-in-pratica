-- S-QS-02: disabled, additive storage foundation. No source data copy, legacy
-- routine/ACL/FK replacement, public RPC, resolver switch or installation DML.
-- Contract: docs/question-storage-scalability.md, final S-QS-01 §§1–8.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Match ECMAScript trim/whitespace without changing the stored authored text.
create function private.qs_trim(value text) returns text
language sql immutable strict set search_path='' as $$
  select btrim(value, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
$$;
create function private.qs_hash(value text) returns bytea
language sql immutable strict set search_path='' as $$
  select sha256(convert_to(value,'UTF8'));
$$;
-- Valid v1 questions contain only objects, arrays and strings. JSONB retains
-- their exact strings and array order; object order is canonical UTF-8/C order.
create function private.qs_canonical(value jsonb) returns text
language plpgsql immutable strict set search_path='' as $$
declare result text;
begin
  case jsonb_typeof(value)
    when 'object' then
      select '{'||coalesce(string_agg(to_jsonb(k)::text||':'||private.qs_canonical(v),',' order by k collate "C"),'')||'}'
        into result from jsonb_each(value) as fields(k,v);
    when 'array' then
      select '['||coalesce(string_agg(private.qs_canonical(v),',' order by n),'')||']'
        into result from jsonb_array_elements(value) with ordinality as items(v,n);
    else result := value::text;
  end case;
  return result;
end;
$$;
create function private.qs_label(value text) returns text
language sql immutable strict set search_path='' as $$
  select lower(normalize(regexp_replace(value,
    U&'[\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF]+',' ','g'),NFC) collate "default");
$$;

create table private.question_versions (
  version_id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.quiz_editions(id),
  question_id text collate "C" not null check (question_id ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'),
  type text not null check (type in ('multiple-choice','text-input')),
  prompt text not null check (length(private.qs_trim(prompt))>0),
  metadata jsonb not null check (jsonb_typeof(metadata)='object'),
  options jsonb,
  content_hash bytea not null check (octet_length(content_hash)=32),
  hash_version smallint not null check (hash_version=1),
  created_at timestamptz not null default now(),
  unique (edition_id,version_id),
  unique (edition_id,hash_version,content_hash),
  check ((type='text-input' and options is null) or
    (type='multiple-choice' and options is not null and jsonb_typeof(options)='array' and jsonb_array_length(options)>=2))
);
create table private.question_version_keys (
  version_id uuid primary key,
  edition_id uuid not null,
  question_id text collate "C" not null,
  type text not null check (type in ('multiple-choice','text-input')),
  correct_option_id text,
  accepted_answers text[],
  explanation text check (explanation is null or length(private.qs_trim(explanation))>0),
  foreign key (edition_id,version_id) references private.question_versions(edition_id,version_id),
  check ((type='multiple-choice' and correct_option_id is not null and accepted_answers is null) or
    (type='text-input' and correct_option_id is null and accepted_answers is not null
      and cardinality(accepted_answers)>0 and array_ndims(accepted_answers)=1
      and array_lower(accepted_answers,1)=1 and array_position(accepted_answers,null) is null))
);
create index question_version_keys_edition_idx on private.question_version_keys(edition_id);
create table private.revision_storage (
  revision_id uuid primary key,
  edition_id uuid not null,
  backend text not null check (backend in ('legacy','versions')),
  state text not null check (state in ('copying','ready')),
  generation bigint not null default 0 check (generation>=0),
  source_revision_id uuid references public.edition_revisions(id) on delete set null,
  source_generation bigint check (source_generation>=0),
  copy_after_position bigint check (copy_after_position>=0),
  fork_operation_id uuid,
  fork_request_hash bytea check (octet_length(fork_request_hash)=32),
  source_digest bytea check (octet_length(source_digest)=32),
  verified_digest bytea check (octet_length(verified_digest)=32),
  verified_count bigint check (verified_count>=0),
  verified_at timestamptz,
  unique (edition_id,fork_operation_id),
  unique (edition_id,revision_id),
  foreign key (edition_id,revision_id) references public.edition_revisions(edition_id,id),
  check ((fork_operation_id is null)=(fork_request_hash is null)),
  check (source_revision_id is distinct from revision_id),
  check (state<>'ready' or (verified_digest is not null and verified_count is not null and verified_at is not null))
);
create index revision_storage_edition_idx on private.revision_storage(edition_id);
create index revision_storage_source_idx on private.revision_storage(source_revision_id);
create table private.revision_question_memberships (
  revision_id uuid not null,
  edition_id uuid not null,
  question_id text collate "C" not null,
  version_id uuid not null,
  type text not null check (type in ('multiple-choice','text-input')),
  position bigint not null check (position>=0),
  category text collate "C", verb text collate "C", tense text collate "C",
  polarity text collate "C", person text collate "C", pronoun_variant text collate "C", subtopic text collate "C",
  primary key (revision_id,question_id), unique (revision_id,position),
  foreign key (edition_id,revision_id) references private.revision_storage(edition_id,revision_id),
  foreign key (edition_id,version_id) references private.question_versions(edition_id,version_id)
);
create index qs_membership_version_idx on private.revision_question_memberships(version_id);
create index qs_membership_edition_idx on private.revision_question_memberships(edition_id);
create index qs_membership_verb_idx on private.revision_question_memberships
  (revision_id,private.qs_hash(verb),private.qs_hash(tense),private.qs_hash(polarity),private.qs_hash(person),position) where verb is not null;
create index qs_membership_tense_idx on private.revision_question_memberships
  (revision_id,private.qs_hash(tense),private.qs_hash(verb),position) where tense is not null;
create index qs_membership_category_idx on private.revision_question_memberships
  (revision_id,private.qs_hash(category),private.qs_hash(subtopic),private.qs_hash(pronoun_variant),position);
create index qs_membership_subtopic_idx on private.revision_question_memberships
  (revision_id,private.qs_hash(subtopic),position) where subtopic is not null;
create table private.revision_filter_definitions (
  revision_id uuid not null references private.revision_storage(revision_id),
  filter_key text collate "C" not null check (filter_key in ('category','verb','tense','person','polarity','pronounVariant','subtopic')),
  position bigint not null check (position>=0),
  label text not null check (length(private.qs_trim(label))>0),
  labels_present boolean not null,
  primary key (revision_id,filter_key), unique (revision_id,position),
  check (not labels_present or filter_key='subtopic')
);
create table private.revision_filter_values (
  revision_id uuid not null, filter_key text collate "C" not null,
  value_hash bytea not null check (octet_length(value_hash)=32),
  value text collate "C" not null check (length(value)>0 and value=private.qs_trim(value) and value<>'__unassigned'),
  position bigint not null check (position>=0),
  display_label text check (length(display_label)>0 and display_label=private.qs_trim(display_label)),
  label_position bigint check (label_position>=0),
  primary key (revision_id,filter_key,value_hash), unique (revision_id,filter_key,position),
  foreign key (revision_id,filter_key) references private.revision_filter_definitions(revision_id,filter_key),
  check ((display_label is null)=(label_position is null)),
  check (filter_key='subtopic' or display_label is null)
);
create unique index qs_filter_label_position_idx on private.revision_filter_values(revision_id,filter_key,label_position) where label_position is not null;
create table private.revision_summaries (
  revision_id uuid primary key references private.revision_storage(revision_id),
  generation bigint not null check (generation>=0),
  rule_version text not null check (length(private.qs_trim(rule_version))>0),
  question_count bigint not null check (question_count>=0),
  selected_all_count bigint not null check (selected_all_count>=0 and selected_all_count<=question_count),
  engine text not null check (engine in ('conjugation','pronouns','independent')),
  content_digest bytea not null check (octet_length(content_digest)=32),
  complete boolean not null
);
create table private.revision_inventory (
  revision_id uuid not null references private.revision_storage(revision_id),
  dimension text collate "C" not null check (dimension in ('category','verb','tense','person','polarity','pronounVariant','subtopic')),
  value_hash bytea not null check (octet_length(value_hash)=32),
  value text collate "C" not null check (length(value)>0),
  generation bigint not null check (generation>=0),
  question_count bigint not null check (question_count>0),
  primary key (revision_id,dimension,value_hash),
  check (value<>'__unassigned' or dimension='subtopic')
);
create index qs_inventory_page_idx on private.revision_inventory(revision_id,dimension,(left(value,120) collate "C"),value_hash);
create table private.revision_slot_counts (
  revision_id uuid not null references private.revision_storage(revision_id),
  block_kind text collate "C" not null check (block_kind in ('personal-six-person','impersonal-single-form','imperative-four-person','pronouns')),
  block_hash bytea not null check (octet_length(block_hash)=32),
  slot_key text collate "C" not null,
  block_key jsonb not null check (jsonb_typeof(block_key)='array'),
  generation bigint not null check (generation>=0),
  candidate_count bigint not null check (candidate_count>=0),
  required_count integer not null check (required_count>0),
  primary key (revision_id,block_kind,block_hash,slot_key),
  check (block_kind<>'impersonal-single-form' or required_count=1)
);
-- The PK already supplies the required (revision,kind,hash) prefix index.
create table private.import_batches (
  edition_id uuid not null references public.quiz_editions(id), operation_id uuid not null,
  revision_id uuid not null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('append','edit','fork','copy','import')),
  raw_sha256 bytea not null check (octet_length(raw_sha256)=32),
  request_sha256 bytea not null check (octet_length(request_sha256)=32),
  origin text not null check (length(private.qs_trim(origin))>0),
  base_generation bigint not null check (base_generation>=0),
  result_generation bigint not null check (result_generation>=base_generation),
  inserted_count bigint not null check (inserted_count>=0 and inserted_count<=5000),
  committed_at timestamptz not null default now(),
  primary key (edition_id,operation_id),
  foreign key (edition_id,revision_id) references private.revision_storage(edition_id,revision_id)
);
create index qs_import_revision_idx on private.import_batches(revision_id,committed_at,operation_id);
create index qs_import_actor_idx on private.import_batches(actor_id);
create table private.revision_validation (
  revision_id uuid not null references private.revision_storage(revision_id),
  generation bigint not null check (generation>=0),
  rule_version text collate "C" not null check (length(private.qs_trim(rule_version))>0),
  status text not null check (status in ('running','failed','complete')),
  after_position bigint check (after_position>=0),
  checked_count bigint not null default 0 check (checked_count>=0),
  rolling_digest bytea check (octet_length(rolling_digest)=32),
  declarations_after jsonb check (jsonb_typeof(declarations_after) in ('array','object')),
  error_count bigint not null default 0 check (error_count>=0),
  started_at timestamptz not null default now(), completed_at timestamptz,
  initiated_by uuid references public.profiles(id) on delete set null,
  primary key (revision_id,generation,rule_version),
  check (completed_at is null or completed_at>=started_at),
  check (status<>'complete' or (rolling_digest is not null and completed_at is not null and checked_count>0 and error_count=0)),
  check (status='running' or completed_at is not null)
);
create index qs_validation_initiator_idx on private.revision_validation(initiated_by);
create table private.revision_validation_errors (
  revision_id uuid not null, generation bigint not null, rule_version text collate "C" not null,
  error_number bigint not null check (error_number between 1 and 1000),
  field_path text not null check (length(private.qs_trim(field_path))>0),
  message text not null check (length(private.qs_trim(message))>0),
  primary key (revision_id,generation,rule_version,error_number),
  foreign key (revision_id,generation,rule_version) references private.revision_validation(revision_id,generation,rule_version)
);

create function private.qs_lock_group(target uuid) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  perform q.id from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id where e.id=target for share of q;
  perform id from public.quiz_editions where id=target for update;
  if not found then raise exception 'Gruppo inesistente.' using errcode='23503'; end if;
end;
$$;
create function private.qs_lock_revision(target uuid) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare owner_id uuid;
begin
  select edition_id into owner_id from public.edition_revisions where id=target;
  perform private.qs_lock_group(owner_id);
  perform id from public.edition_revisions where id=target for update;
  if not found then raise exception 'Revisione inesistente.' using errcode='23503'; end if;
end;
$$;
create function private.qs_validate_question(target uuid, document jsonb) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare m jsonb; item jsonb; kind text; category text;
begin
  if document is null or jsonb_typeof(document)<>'object' or
    not (document ?& array['id','type','prompt','metadata']) or
    document - array['id','type','prompt','metadata','options','correctOptionId','acceptedAnswers','explanation'] <> '{}' or
    jsonb_typeof(document->'id') is distinct from 'string' or (document->>'id') collate "C" !~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$' or
    jsonb_typeof(document->'type') is distinct from 'string' or document->>'type' not in ('multiple-choice','text-input') or
    jsonb_typeof(document->'prompt') is distinct from 'string' or length(private.qs_trim(document->>'prompt'))=0 or
    (document ? 'explanation' and (jsonb_typeof(document->'explanation') is distinct from 'string' or length(private.qs_trim(document->>'explanation'))=0)) then
    raise exception 'Domanda non valida: controlla identificatore, tipo e testi.' using errcode='23514';
  end if;
  m := document->'metadata';
  if jsonb_typeof(m) is distinct from 'object' or
    m - array['category','verb','tense','person','pronounVariant','subtopic','polarity'] <> '{}' then
    raise exception 'Metadati non validi.' using errcode='23514';
  end if;
  if exists (select 1 from jsonb_each(m) f where jsonb_typeof(f.value)<>'string'
    or length(private.qs_trim(f.value#>>'{}'))=0 or f.value#>>'{}'<>private.qs_trim(f.value#>>'{}')) or
    (m ? 'subtopic' and (length(m->>'subtopic')>120 or (m->>'subtopic') collate "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$')) then
    raise exception 'Valori dei metadati non validi.' using errcode='23514';
  end if;
  category := private.question_primary_category(m);
  if category is null or not exists (select 1 from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id
      where e.id=target and q.primary_category collate "C"=category collate "C") then
    raise exception 'Categoria o paradigma incompatibile con il gruppo.' using errcode='23514';
  end if;
  kind := document->>'type';
  if kind='text-input' then
    if document ?| array['options','correctOptionId'] or jsonb_typeof(document->'acceptedAnswers') is distinct from 'array' then
      raise exception 'Risposte scritte non valide.' using errcode='23514';
    end if;
    if jsonb_array_length(document->'acceptedAnswers')=0 or exists (select 1 from jsonb_array_elements(document->'acceptedAnswers') a
      where jsonb_typeof(a)<>'string' or length(private.qs_trim(a#>>'{}'))=0) then
      raise exception 'Inserisci almeno una risposta non vuota.' using errcode='23514';
    end if;
  else
    if document ? 'acceptedAnswers' or jsonb_typeof(document->'options') is distinct from 'array' or
      jsonb_typeof(document->'correctOptionId') is distinct from 'string' then
      raise exception 'Opzioni non valide.' using errcode='23514';
    end if;
    if jsonb_array_length(document->'options')<2 then raise exception 'Inserisci almeno due opzioni.' using errcode='23514'; end if;
    for item in select * from jsonb_array_elements(document->'options') loop
      if jsonb_typeof(item)<>'object' or not (item ?& array['id','text']) or item-array['id','text']<>'{}' or
        jsonb_typeof(item->'id') is distinct from 'string' or (item->>'id') collate "C" !~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$' or
        jsonb_typeof(item->'text') is distinct from 'string' or length(private.qs_trim(item->>'text'))=0 then
        raise exception 'Identificatore o testo dell’opzione non valido.' using errcode='23514';
      end if;
    end loop;
    if (select count(*)<>count(distinct (o->>'id') collate "C") from jsonb_array_elements(document->'options') o) or
      not exists (select 1 from jsonb_array_elements(document->'options') o where (o->>'id') collate "C"=(document->>'correctOptionId') collate "C") then
      raise exception 'Opzioni duplicate o risposta corretta inesistente.' using errcode='23514';
    end if;
  end if;
end;
$$;
create function private.qs_question_document(target uuid) returns jsonb
language sql stable security definer set search_path='' set statement_timeout='60s' as $$
  select jsonb_build_object('id',v.question_id,'type',v.type,'prompt',v.prompt,'metadata',v.metadata)
    || case when v.type='text-input' then jsonb_build_object('acceptedAnswers',k.accepted_answers)
      else jsonb_build_object('options',v.options,'correctOptionId',k.correct_option_id) end
    || case when k.explanation is null then '{}'::jsonb else jsonb_build_object('explanation',k.explanation) end
  from private.question_versions v join private.question_version_keys k using (edition_id,version_id,question_id,type)
  where v.version_id=target;
$$;
create function private.qs_immutable() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Contenuto immutabile: crea una nuova versione.' using errcode='23514';
end;
$$;
create trigger qs_immutable_version before update or delete on private.question_versions for each row execute function private.qs_immutable();
create trigger qs_immutable_key before update or delete on private.question_version_keys for each row execute function private.qs_immutable();
create function private.qs_version_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare v private.question_versions;
begin
  perform private.qs_lock_group(NEW.edition_id);
  if TG_TABLE_NAME='question_version_keys' then
    select * into v from private.question_versions where version_id=NEW.version_id;
    if not found or row(NEW.edition_id,NEW.question_id,NEW.type) is distinct from row(v.edition_id,v.question_id,v.type) then
      raise exception 'Chiave incompatibile con la versione.' using errcode='23514';
    end if;
  end if;
  return NEW;
end;
$$;
create trigger qs_version_insert before insert on private.question_versions for each row execute function private.qs_version_guard();
create trigger qs_key_insert before insert on private.question_version_keys for each row execute function private.qs_version_guard();
create function private.qs_version_complete() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare v private.question_versions; document jsonb;
begin
  select * into v from private.question_versions where version_id=NEW.version_id;
  document := private.qs_question_document(NEW.version_id);
  if document is null then raise exception 'La versione richiede una chiave di risposta.' using errcode='23514'; end if;
  perform private.qs_validate_question(v.edition_id,document);
  if v.content_hash is distinct from private.qs_hash(private.qs_canonical(document)) then
    raise exception 'Impronta del contenuto non valida.' using errcode='23514';
  end if;
  return null;
end;
$$;
create constraint trigger qs_version_complete after insert on private.question_versions
  deferrable initially deferred for each row execute function private.qs_version_complete();
create constraint trigger qs_key_complete after insert on private.question_version_keys
  deferrable initially deferred for each row execute function private.qs_version_complete();
-- Owner-only one-question primitive, not an administrative/public API or batch
-- importer. Later server wrappers must independently enforce live eligibility,
-- target lifecycle, preview/idempotency/generation and full Zod semantics.
create function private.qs_put_question(target uuid, document jsonb) returns uuid
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare fingerprint bytea; existing uuid; canonical text;
begin
  if document is null or octet_length(document::text)>4194304 then
    raise exception 'Domanda troppo grande.' using errcode='22023';
  end if;
  perform private.qs_validate_question(target,document);
  canonical := private.qs_canonical(document);
  if octet_length(canonical)>2097152 then raise exception 'Domanda troppo grande.' using errcode='22023'; end if;
  fingerprint := private.qs_hash(canonical);
  perform private.qs_lock_group(target);
  select version_id into existing from private.question_versions where edition_id=target and hash_version=1 and content_hash=fingerprint;
  if found then
    if private.qs_question_document(existing) is distinct from document then
      raise exception 'Collisione dell’impronta: verifica amministrativa necessaria.' using errcode='23514';
    end if;
    return existing;
  end if;
  insert into private.question_versions(edition_id,question_id,type,prompt,metadata,options,content_hash,hash_version)
    values (target,document->>'id',document->>'type',document->>'prompt',document->'metadata',document->'options',fingerprint,1)
    returning version_id into existing;
  insert into private.question_version_keys(version_id,edition_id,question_id,type,correct_option_id,accepted_answers,explanation)
    values (existing,target,document->>'id',document->>'type',document->>'correctOptionId',
      case when document->>'type'='text-input' then array(select jsonb_array_elements_text(document->'acceptedAnswers')) end,document->>'explanation');
  return existing;
end;
$$;

create function private.qs_registry_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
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
  -- There is intentionally no readiness attestation operation in 02. Later
  -- parity/validation migrations replace this closed gate with certified paths.
  if TG_OP<>'DELETE' and NEW.state='ready' then
    raise exception 'Attestazione di completezza non ancora abilitata.' using errcode='23514';
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  if NEW.backend='versions' and exists(select 1 from public.edition_revisions where id=target and
    (status<>'draft' or filters<>'[]'::jsonb)) then
    raise exception 'Il nuovo backend richiede una bozza con dichiarazioni separate.' using errcode='23514';
  end if;
  return NEW;
end;
$$;
create trigger qs_registry_guard before insert or update or delete on private.revision_storage
  for each row execute function private.qs_registry_guard();

create function private.qs_child_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; v private.question_versions; definition private.revision_filter_definitions;
begin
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

-- Derived hashes are calculated in SQL; exact-value comparisons also defend
-- hash hits. No hash-only predicate may be used by future selective readers.
create function private.qs_derived_guard() returns trigger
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

-- Generation changes once per changed revision per SQL statement. Derived
-- rows are invalidated, not counted as another content edit. Validation errors
-- are retained with the failed generation for protected audit inspection.
create function private.qs_invalidate(target uuid) returns void
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  update private.revision_storage set generation=generation+1,
    verified_digest=null,verified_count=null,verified_at=null where revision_id=target;
  update private.revision_summaries set complete=false,generation=generation+1 where revision_id=target;
  update private.revision_validation set status='failed',completed_at=clock_timestamp()
    where revision_id=target and status in ('running','complete');
end;
$$;
create function private.qs_changed_statement() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
begin
  if TG_OP='INSERT' then
    for target in select distinct revision_id from qs_new order by revision_id loop perform private.qs_invalidate(target); end loop;
  elsif TG_OP='DELETE' then
    for target in select distinct revision_id from qs_old order by revision_id loop perform private.qs_invalidate(target); end loop;
  else
    for target in select distinct revision_id from (
      (select * from qs_new except select * from qs_old) union (select * from qs_old except select * from qs_new)
    ) changes order by revision_id loop perform private.qs_invalidate(target); end loop;
  end if;
  return null;
end;
$$;
-- Transition relations are named only by the static trigger definitions below.
do $$
declare name text;
begin
  foreach name in array array['revision_question_memberships','revision_filter_definitions','revision_filter_values'] loop
    execute format('create trigger qs_child_guard before insert or update or delete on private.%I for each row execute function private.qs_child_guard()',name);
    execute format('create trigger qs_changed_insert after insert on private.%I referencing new table as qs_new for each statement execute function private.qs_changed_statement()',name);
    execute format('create trigger qs_changed_update after update on private.%I referencing old table as qs_old new table as qs_new for each statement execute function private.qs_changed_statement()',name);
    execute format('create trigger qs_changed_delete after delete on private.%I referencing old table as qs_old for each statement execute function private.qs_changed_statement()',name);
  end loop;
  foreach name in array array['revision_summaries','revision_inventory','revision_slot_counts','revision_validation','revision_validation_errors'] loop
    execute format('create trigger qs_derived_guard before insert or update or delete on private.%I for each row execute function private.qs_derived_guard()',name);
  end loop;
end;
$$;

-- SQL-level deferred label validation includes implicit slug labels, NFC/case/
-- whitespace ambiguity and the reserved mixed-content unassigned label.
create function private.qs_labels_complete() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
begin
  if TG_OP='DELETE' then target:=OLD.revision_id; else target:=NEW.revision_id; end if;
  if exists(select 1 from private.revision_filter_values f join private.revision_filter_definitions d using(revision_id,filter_key)
    where f.revision_id=target and f.display_label is not null and not d.labels_present) or exists(
    select 1 from private.revision_filter_values where revision_id=target and filter_key='subtopic'
    group by private.qs_label(coalesce(display_label,replace(value,'-',' '))) having count(*)>1) or (
      exists(select 1 from private.revision_question_memberships where revision_id=target and subtopic is null) and
      exists(select 1 from private.revision_question_memberships where revision_id=target and subtopic is not null) and
      exists(select 1 from private.revision_filter_values where revision_id=target and filter_key='subtopic'
        and private.qs_label(coalesce(display_label,replace(value,'-',' ')))=private.qs_label('Senza sottoargomento'))
    ) then raise exception 'Etichette dei sottoargomenti ambigue.' using errcode='23514'; end if;
  return null;
end;
$$;
create constraint trigger qs_labels_complete after insert or update or delete on private.revision_filter_values
  deferrable initially deferred for each row execute function private.qs_labels_complete();
create constraint trigger qs_labels_complete after insert or update or delete on private.revision_filter_definitions
  deferrable initially deferred for each row execute function private.qs_labels_complete();
create constraint trigger qs_labels_complete after insert or update or delete on private.revision_question_memberships
  deferrable initially deferred for each row execute function private.qs_labels_complete();

-- Erasure may clear the nullable actor reference, never change the receipt.
create function private.qs_receipt_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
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
create trigger qs_receipt_guard before insert or update or delete on private.import_batches
  for each row execute function private.qs_receipt_guard();

-- Additive parent hooks, leaving all existing routines/permissions intact.
-- No certificate/publication path for new backend is opened by this migration.
create function private.qs_header_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if TG_OP='DELETE' then
    if exists(select 1 from private.revision_storage where source_revision_id=OLD.id and state='copying') then
      raise exception 'La revisione è origine di una copia in corso.' using errcode='23514';
    end if;
    return OLD;
  end if;
  if exists(select 1 from private.revision_storage where revision_id=NEW.id and backend='versions') then
    if NEW.status='published' or NEW.filters<>'[]'::jsonb then
      raise exception 'Pubblicazione del nuovo backend non ancora abilitata.' using errcode='23514';
    end if;
  end if;
  return NEW;
end;
$$;
create trigger qs_header_guard before update or delete on public.edition_revisions for each row execute function private.qs_header_guard();
create function private.qs_legacy_child_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if (TG_OP<>'INSERT' and exists(select 1 from private.revision_storage where revision_id=OLD.revision_id and backend='versions')) or
    (TG_OP<>'DELETE' and exists(select 1 from private.revision_storage where revision_id=NEW.revision_id and backend='versions')) then
    raise exception 'Il nuovo backend non ammette scritture nel vecchio archivio.' using errcode='23514';
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create trigger qs_legacy_child_guard before insert or update or delete on public.revision_questions for each row execute function private.qs_legacy_child_guard();
create trigger qs_legacy_child_guard before insert or update or delete on public.revision_answer_keys for each row execute function private.qs_legacy_child_guard();
create function private.qs_header_changed() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
begin
  for target in select n.id from qs_new n join qs_old o using(id) join private.revision_storage s on s.revision_id=n.id
    where n.status='draft' and (to_jsonb(n)-array['updated_at','edited_by']) is distinct from
      (to_jsonb(o)-array['updated_at','edited_by']) order by n.id loop
    perform private.qs_lock_revision(target);
    perform private.qs_invalidate(target);
  end loop;
  return null;
end;
$$;
create trigger qs_header_changed after update on public.edition_revisions referencing old table as qs_old new table as qs_new
  for each statement execute function private.qs_header_changed();
create function private.qs_pointer_guard() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
begin
  if NEW.active_revision_id is not null and exists(select 1 from private.revision_storage where revision_id=NEW.active_revision_id and backend='versions') then
    raise exception 'Attivazione del nuovo backend non ancora abilitata.' using errcode='23514';
  end if;
  return NEW;
end;
$$;
create trigger qs_pointer_guard before insert or update on public.quiz_editions for each row execute function private.qs_pointer_guard();
create function private.qs_pointer_changed() returns trigger
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid;
begin
  for target in select s.revision_id from qs_new n join qs_old o using(id)
    join private.revision_storage s on s.edition_id=n.id join public.edition_revisions r on r.id=s.revision_id
    where r.status='draft' and row(n.active_revision_id,n.visibility) is distinct from row(o.active_revision_id,o.visibility)
    order by s.revision_id loop
    perform private.qs_lock_revision(target); perform private.qs_invalidate(target);
  end loop;
  return null;
end;
$$;
create trigger qs_pointer_changed after update on public.quiz_editions referencing old table as qs_old new table as qs_new
  for each statement execute function private.qs_pointer_changed();

-- Default-deny every new relation, including service BYPASSRLS. No policy,
-- view, application EXECUTE grant, sequence or public-schema wrapper is added.
do $$
declare name text; routine regprocedure;
begin
  foreach name in array array['question_versions','question_version_keys','revision_storage','revision_question_memberships',
    'revision_filter_definitions','revision_filter_values','revision_summaries','revision_inventory','revision_slot_counts',
    'import_batches','revision_validation','revision_validation_errors'] loop
    execute format('alter table private.%I enable row level security',name);
    execute format('revoke all on private.%I from public,anon,authenticated,service_role',name);
  end loop;
  for routine in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and left(p.proname,3)='qs_' loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',routine);
  end loop;
end;
$$;
