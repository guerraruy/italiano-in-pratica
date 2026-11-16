-- S-QS-06: dormant administrative operations. No population or activation.
create table private.draft_copy_jobs (
  revision_id uuid primary key references private.revision_storage(revision_id),
  edition_id uuid not null references public.quiz_editions(id),
  operation_id uuid not null, actor_id uuid references public.profiles(id) on delete set null,
  request_hash bytea not null check (octet_length(request_hash)=32),
  source_revision_id uuid references public.edition_revisions(id),
  source_generation bigint check (source_generation>=0),
  source_count bigint not null check (source_count>=0),
  source_digest bytea,
  expected_active_revision uuid,
  state text not null default 'copying' check (state in ('copying','complete')),
  phase text not null default 'definitions' check (phase in ('definitions','values','questions','complete')),
  after_position bigint,
  after_key text collate "C",
  processed bigint not null default 0 check (processed>=0),
  step bigint not null default 0 check (step>=0),
  target_generation bigint not null default 0 check (target_generation>=0),
  created_at timestamptz not null default now(), completed_at timestamptz,
  unique (edition_id,operation_id),
  foreign key (edition_id,revision_id) references private.revision_storage(edition_id,revision_id),
  check ((state='complete')=(phase='complete')),
  check ((state='complete')=(completed_at is not null)),
  check (source_digest is null or octet_length(source_digest)=32)
);
create index qs_copy_source_idx on private.draft_copy_jobs(source_revision_id);
create index qs_copy_actor_idx on private.draft_copy_jobs(actor_id);
alter table private.draft_copy_jobs enable row level security;
revoke all on private.draft_copy_jobs from public,anon,authenticated,service_role;

-- Literal prefix search; bounded index keys even for historically long text.
create index qs_version_id_prefix_idx on private.question_versions
  (edition_id,(left(question_id,120)) collate "C",version_id);
create index qs_version_prompt_prefix_idx on private.question_versions
  (edition_id,(left(prompt,120)) collate "C",version_id);
create index qs_version_prompt_match_idx on private.question_versions
  (edition_id,(md5(lower(private.qs_trim(prompt)))));

create function private.qs_admin() returns uuid
language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
begin
  if not coalesce(private.is_admin(),false) then
    raise exception 'Accesso amministrativo non consentito.' using errcode='42501';
  end if;
  return auth.uid();
end;
$$;

create function private.qs_admin_draft(target uuid, expected bigint, pointer uuid, complete_job boolean default true)
returns private.revision_storage
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare s private.revision_storage;
begin
  perform private.qs_admin();
  perform private.qs_lock_revision(target);
  perform private.qs_admin();
  select * into s from private.revision_storage where revision_id=target for update;
  if not found or s.backend<>'versions' or not exists(select 1 from public.edition_revisions r
    join public.quiz_editions e on e.id=r.edition_id where r.id=target and r.status='draft'
      and e.visibility<>'archived' and e.active_revision_id is not distinct from pointer)
    or s.generation is distinct from expected
    or (select count(*) from public.edition_revisions where edition_id=s.edition_id and status='draft')<>1
    or (complete_job and not exists(select 1 from private.draft_copy_jobs where revision_id=target and state='complete')) then
    raise exception 'Bozza modificata o preparazione incompleta. Aggiorna l’anteprima.' using errcode='40001';
  end if;
  return s;
end;
$$;

-- Generation-bound ordered source identity. Bounded-memory scan, never a bank JSON.
create function private.qs_membership_digest(target uuid) returns bytea
language plpgsql stable security definer set search_path='' set statement_timeout='60s' as $$
declare result bytea:=sha256(''::bytea); row record;
begin
  for row in select m.question_id,m.position,v.content_hash from private.revision_question_memberships m
    join private.question_versions v using(version_id) where m.revision_id=target order by m.position loop
    result:=sha256(result || convert_to(private.qs_canonical(to_jsonb(row)),'UTF8'));
  end loop;
  for row in select to_jsonb(d)-'revision_id' data from private.revision_filter_definitions d where revision_id=target order by position loop
    result:=sha256(result || convert_to(private.qs_canonical(row.data),'UTF8'));
  end loop;
  for row in select to_jsonb(v)-'revision_id' data from private.revision_filter_values v where revision_id=target order by filter_key collate "C",position loop
    result:=sha256(result || convert_to(private.qs_canonical(row.data),'UTF8'));
  end loop;
  return result;
end;
$$;

-- Input source is certified legacy or a completed versions draft. Empty source
-- is allowed only for an existing empty destination group, never public content.
create function private.qs_import_begin(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare actor uuid; eid uuid:=(input->>'groupId')::uuid; src uuid:=(input->>'sourceId')::uuid;
  op uuid:=(input->>'operationId')::uuid; pointer uuid:=(input->>'activeRevisionId')::uuid;
  h bytea:=private.qs_hash(private.qs_canonical(input)); job private.draft_copy_jobs;
  source public.edition_revisions; ss private.revision_storage; target uuid; n integer; count_source bigint:=0; digest bytea;
begin
  actor:=private.qs_admin();
  if input is null or octet_length(input::text)>16384 or eid is null or op is null
    or input-array['groupId','sourceId','operationId','activeRevisionId','title','settings']<>'{}'::jsonb then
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
        (ss.backend='versions' and source.status='draft' and exists(select 1 from private.draft_copy_jobs where revision_id=src and state='complete')))
      or (source.edition_id=eid and src is distinct from pointer)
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

create function private.qs_import_copy(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare actor uuid; target uuid:=(input->>'revisionId')::uuid; expected_step bigint:=(input->>'step')::bigint;
  cap integer:=coalesce((input->>'limit')::integer,1000); job private.draft_copy_jobs; s private.revision_storage;
  row record; v uuid; consumed integer:=0; bytes integer:=0; doc jsonb; g bigint;
begin
  actor:=private.qs_admin();
  if target is null or expected_step is null or cap not between 1 and 1000 or octet_length(input::text)>16384
    or input-array['revisionId','step','limit']<>'{}'::jsonb then raise exception 'Pagina non valida.' using errcode='22023'; end if;
  -- qs_lock_revision also locks family and destination; source group ordering
  -- must precede it for independent copies.
  perform 1 from public.quizzes where id in(select quiz_id from public.quiz_editions where id in
    (select edition_id from private.draft_copy_jobs where revision_id=target union select edition_id from public.edition_revisions where id=(select source_revision_id from private.draft_copy_jobs where revision_id=target))) order by id for share;
  perform 1 from public.quiz_editions where id in(select edition_id from private.draft_copy_jobs where revision_id=target
    union select edition_id from public.edition_revisions where id=(select source_revision_id from private.draft_copy_jobs where revision_id=target)) order by id for update;
  perform 1 from public.edition_revisions where id=target or id=(select source_revision_id from private.draft_copy_jobs where revision_id=target) order by id for update;
  select * into job from private.draft_copy_jobs where revision_id=target for update;
  actor:=private.qs_admin();
  if not found or job.actor_id is distinct from actor then raise exception 'Operazione non disponibile.' using errcode='42501'; end if;
  if expected_step>job.step then raise exception 'Pagina in conflitto.' using errcode='40001'; end if;
  if expected_step<job.step or job.state='complete' then
    return jsonb_build_object('revisionId',target,'state',job.state,'step',job.step,'processed',job.processed,'generation',job.target_generation,'replayed',true);
  end if;
  s:=private.qs_admin_draft(target,job.target_generation,job.expected_active_revision,false);
  if not exists(select 1 from private.revision_storage where revision_id=job.source_revision_id and generation=job.source_generation)
    then
    raise exception 'Origine modificata: copia interrotta.' using errcode='40001';
  end if;
  if job.phase='definitions' then
    for row in select * from private.revision_filter_definitions where revision_id=job.source_revision_id
      and (job.after_position is null or position>job.after_position) order by position limit cap loop
      if consumed>0 and bytes+octet_length(to_jsonb(row)::text)>524288 then exit; end if;
      bytes:=bytes+octet_length(to_jsonb(row)::text);
      if bytes>2097152 then raise exception 'Dichiarazione troppo grande.' using errcode='54000'; end if;
      insert into private.revision_filter_definitions values(target,row.filter_key,row.position,row.label,row.labels_present);
      job.after_position:=row.position; consumed:=consumed+1;
    end loop;
    if not exists(select 1 from private.revision_filter_definitions where revision_id=job.source_revision_id and (job.after_position is null or position>job.after_position)) then job.phase:='values'; job.after_position:=null; end if;
  elsif job.phase='values' then
    for row in select * from private.revision_filter_values where revision_id=job.source_revision_id and
      (job.after_key is null or (filter_key collate "C",position)>(job.after_key collate "C",job.after_position)) order by filter_key collate "C",position limit cap loop
      -- Defer labels' cross-row ambiguity checks until each atomic page commits.
      if consumed>0 and bytes+octet_length(to_jsonb(row)::text)>524288 then exit; end if;
      bytes:=bytes+octet_length(to_jsonb(row)::text);
      if bytes>2097152 then raise exception 'Valore del filtro troppo grande.' using errcode='54000'; end if;
      insert into private.revision_filter_values(revision_id,filter_key,value,value_hash,position,display_label,label_position)
        values(target,row.filter_key,row.value,row.value_hash,row.position,row.display_label,row.label_position);
      job.after_key:=row.filter_key; job.after_position:=row.position; consumed:=consumed+1;
    end loop;
    if not exists(select 1 from private.revision_filter_values where revision_id=job.source_revision_id and (job.after_key is null or (filter_key collate "C",position)>(job.after_key collate "C",job.after_position))) then job.phase:='questions'; job.after_position:=null; job.after_key:=null; end if;
  else
    for row in select m.* from private.revision_question_memberships m where revision_id=job.source_revision_id
      and (job.after_position is null or position>job.after_position) order by position limit cap loop
      v:=row.version_id;
      if row.edition_id<>job.edition_id then
        doc:=private.qs_question_document(v);
        if consumed>0 and bytes+octet_length(private.qs_canonical(doc))>524288 then exit; end if;
        bytes:=bytes+octet_length(private.qs_canonical(doc));
        v:=private.qs_put_question(job.edition_id,doc);
      end if;
      insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,category,verb,tense,polarity,person,pronoun_variant,subtopic)
        values(target,job.edition_id,row.question_id,v,row.type,row.position,row.category,row.verb,row.tense,row.polarity,row.person,row.pronoun_variant,row.subtopic);
      job.after_position:=row.position; job.processed:=job.processed+1; consumed:=consumed+1;
    end loop;
    if not exists(select 1 from private.revision_question_memberships where revision_id=job.source_revision_id and (job.after_position is null or position>job.after_position)) then
      if job.processed<>job.source_count or private.qs_membership_digest(target) is distinct from job.source_digest then
        raise exception 'Copia incompleta.' using errcode='23514';
      end if;
      job.phase:='complete'; job.state:='complete'; job.completed_at:=clock_timestamp();
    end if;
  end if;
  select generation into g from private.revision_storage where revision_id=target;
  update private.draft_copy_jobs set phase=job.phase,state=job.state,after_position=job.after_position,after_key=job.after_key,
    processed=job.processed,step=step+1,target_generation=g,completed_at=job.completed_at where revision_id=target;
  return jsonb_build_object('revisionId',target,'state',job.state,'step',job.step+1,'processed',job.processed,'generation',g,'replayed',false);
end;
$$;

-- Merge declarations only. Existing relative order/labels win; no giant header.
create function private.qs_merge_declarations(target uuid, incoming jsonb) returns void
language plpgsql security definer set search_path='' set statement_timeout='60s' as $$
declare f jsonb; val text; label jsonb; d private.revision_filter_definitions; old private.revision_filter_values; pos bigint;
begin
  if jsonb_typeof(incoming) is distinct from 'array' or jsonb_array_length(incoming)>8 then raise exception 'Filtri non validi.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(incoming) x(value) group by x.value->>'key' having count(*)>1) then raise exception 'Filtro duplicato.' using errcode='23514'; end if;
  for f in select * from jsonb_array_elements(incoming) loop
    if jsonb_typeof(f) is distinct from 'object' or f-array['key','label','values','labels']<>'{}' or
      jsonb_typeof(f->'values') is distinct from 'array' or jsonb_array_length(f->'values')=0 or
      f->>'key' is null or length(private.qs_trim(f->>'label'))=0 or
      (f?'labels' and (f->>'key'<>'subtopic' or jsonb_typeof(f->'labels')<>'array')) then raise exception 'Filtri non validi.' using errcode='23514'; end if;
    if exists(select 1 from jsonb_array_elements(f->'values') x(value) where jsonb_typeof(x.value)<>'string')
      or exists(select 1 from jsonb_array_elements(f->'values') x(value) group by x.value having count(*)>1)
      or exists(select 1 from jsonb_array_elements(coalesce(f->'labels','[]')) x(value) group by x.value->>'value' having count(*)>1) then
      raise exception 'Valori o etichette duplicati nel filtro.' using errcode='23514';
    end if;
    select * into d from private.revision_filter_definitions where revision_id=target and filter_key=f->>'key';
    if found then
      if d.label is distinct from f->>'label' then raise exception 'Etichette dei filtri in conflitto.' using errcode='23514'; end if;
      if f?'labels' and not d.labels_present then update private.revision_filter_definitions set labels_present=true where revision_id=target and filter_key=d.filter_key; end if;
    else
      select coalesce(max(position),-1)+1 into pos from private.revision_filter_definitions where revision_id=target;
      insert into private.revision_filter_definitions values(target,f->>'key',pos,f->>'label',f?'labels');
    end if;
    for val in select jsonb_array_elements_text(f->'values') loop
      select * into old from private.revision_filter_values where revision_id=target and filter_key=f->>'key' and value_hash=private.qs_hash(val);
      if found and old.value is distinct from val then raise exception 'Collisione del filtro.' using errcode='23514'; end if;
      if not found then
        select coalesce(max(position),-1)+1 into pos from private.revision_filter_values where revision_id=target and filter_key=f->>'key';
        insert into private.revision_filter_values(revision_id,filter_key,value,position) values(target,f->>'key',val,pos);
      end if;
    end loop;
    for label in select * from jsonb_array_elements(coalesce(f->'labels','[]')) loop
      select * into old from private.revision_filter_values where revision_id=target and filter_key=f->>'key' and value=label->>'value';
      if not found or (old.display_label is not null and old.display_label is distinct from label->>'label') then raise exception 'Etichette dei sottoargomenti in conflitto.' using errcode='23514'; end if;
      if old.display_label is null then
        select coalesce(max(label_position),-1)+1 into pos from private.revision_filter_values where revision_id=target and filter_key=f->>'key';
        update private.revision_filter_values set display_label=label->>'label',label_position=pos where revision_id=target and filter_key=f->>'key' and value=old.value;
      end if;
    end loop;
  end loop;
end;
$$;

-- Structural declaration/settings checks, without computing publication coverage.
create function private.qs_check_draft_structure(target uuid) returns void
language plpgsql security definer set search_path='' set statement_timeout='60s' as $$
declare d record; q record; settings jsonb;
begin
  select r.settings into settings from public.edition_revisions r where id=target;
  for d in select filter_key from private.revision_filter_definitions where revision_id=target loop
    if exists(select 1 from private.revision_question_memberships m join private.question_versions v using(version_id)
      where m.revision_id=target and
      not (d.filter_key='subtopic' and not(v.metadata?'subtopic')) and
      not (d.filter_key='polarity' and m.tense is distinct from 'imperativo') and
      (v.metadata->>d.filter_key is null or not exists(select 1 from private.revision_filter_values f
        where f.revision_id=target and f.filter_key=d.filter_key and f.value_hash=private.qs_hash(v.metadata->>d.filter_key) and f.value=v.metadata->>d.filter_key))) then
      raise exception 'Metadati non presenti nei filtri dichiarati.' using errcode='23514';
    end if;
  end loop;
  if settings->>'questionSelection'='all-questions' and exists(select 1 from private.revision_question_memberships where revision_id=target and verb is not null)
    or settings->>'questionSelection' is distinct from 'all-questions' and exists(select 1 from private.revision_question_memberships where revision_id=target and category in ('reflexive-unstressed','reflexive-stressed','ne','reflexive-ne')) then
    raise exception 'Selezione delle domande incompatibile.' using errcode='23514';
  end if;
end;
$$;

create function private.qs_import_apply(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare actor uuid; target uuid:=(input->>'revisionId')::uuid; eid uuid:=(input->>'groupId')::uuid;
  op uuid:=(input->>'operationId')::uuid; expected bigint:=(input->>'generation')::bigint;
  pointer uuid:=(input->>'activeRevisionId')::uuid; action text:=input->>'action'; raw bytea:=decode(input->>'rawSha256','hex');
  h bytea:=private.qs_hash(private.qs_canonical(input)); receipt private.import_batches; s private.revision_storage;
  item jsonb; doc jsonb; v uuid; pos bigint; g bigint; total integer:=0; seen text[]:='{}'; old private.revision_question_memberships;
begin
  actor:=private.qs_admin();
  if input is null or octet_length(private.qs_canonical(input))>2097152 or target is null or eid is null or op is null or
    expected is null or expected<0 or action not in ('append','edit') or octet_length(raw) is distinct from 32 or
    input-array['revisionId','groupId','operationId','generation','activeRevisionId','action','rawSha256','origin','questions','filters','title','settings']<>'{}'::jsonb or
    jsonb_typeof(input->'questions') is distinct from 'array' or jsonb_array_length(input->'questions')>(case when action='append' then 5000 else 100 end) or
    (action='append' and jsonb_array_length(input->'questions')=0) then raise exception 'Lotto non valido o troppo grande.' using errcode='22023'; end if;
  perform private.qs_lock_group(eid);
  actor:=private.qs_admin();
  select * into receipt from private.import_batches where edition_id=eid and operation_id=op;
  if found then
    if receipt.actor_id is distinct from actor or receipt.request_sha256<>h or receipt.raw_sha256<>raw or receipt.action<>action or receipt.revision_id<>target then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
    return jsonb_build_object('revisionId',target,'generation',receipt.result_generation,'inserted',receipt.inserted_count,'replayed',true);
  end if;
  s:=private.qs_admin_draft(target,expected,pointer);
  if s.edition_id<>eid then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
  select coalesce(max(position),-1)+1 into pos from private.revision_question_memberships where revision_id=target;
  for item in select * from jsonb_array_elements(input->'questions') loop
    doc:=case when action='append' then item else item->'question' end;
    if action='edit' and (item-array['id','question','remove','expectedVersion']<>'{}' or
      jsonb_typeof(item->'id') is distinct from 'string' or (item->>'remove'='true')=(item?'question')) then raise exception 'Modifica non valida.' using errcode='22023'; end if;
    if coalesce(doc->>'id',item->>'id')=any(seen) then raise exception 'Identificatore duplicato nel lotto.' using errcode='23505'; end if;
    seen:=array_append(seen,coalesce(doc->>'id',item->>'id'));
    select * into old from private.revision_question_memberships where revision_id=target and question_id=case when action='append' then doc->>'id' else item->>'id' end;
    if action='append' and found then raise exception 'Identificatore già presente nel gruppo.' using errcode='23505'; end if;
    if action='edit' then
      if not found or old.version_id is distinct from (item->>'expectedVersion')::uuid or (doc is not null and doc->>'id' is distinct from item->>'id') then raise exception 'Domanda modificata.' using errcode='40001'; end if;
      if item->>'remove'='true' then
        delete from private.revision_question_memberships where revision_id=target and question_id=old.question_id;
        continue;
      end if;
    end if;
    v:=private.qs_put_question(eid,doc);
    if action='append' then
      insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,category,verb,tense,polarity,person,pronoun_variant,subtopic)
        select target,eid,question_id,v,type,pos,metadata->>'category',metadata->>'verb',metadata->>'tense',metadata->>'polarity',metadata->>'person',metadata->>'pronounVariant',metadata->>'subtopic'
        from private.question_versions where version_id=v;
      pos:=pos+1; total:=total+1;
    elsif old.version_id<>v then
      update private.revision_question_memberships m set version_id=v,type=q.type,category=q.metadata->>'category',verb=q.metadata->>'verb',tense=q.metadata->>'tense',polarity=q.metadata->>'polarity',person=q.metadata->>'person',pronoun_variant=q.metadata->>'pronounVariant',subtopic=q.metadata->>'subtopic'
        from private.question_versions q where m.revision_id=target and m.question_id=old.question_id and q.version_id=v;
    end if;
  end loop;
  perform private.qs_merge_declarations(target,coalesce(input->'filters','[]'));
  -- Repeated metadata is legal across questions. Infer each exact value once,
  -- in first-occurrence order; authored declarations above remain strict.
  for item in select jsonb_build_object('key',inferred.filter_key,'label',inferred.label,'values',jsonb_agg(inferred.value order by inferred.first_position)) from (
    select d.filter_key,d.label,(q.metadata->>d.filter_key) collate "C" value,min(x.ordinality) first_position
      from private.revision_filter_definitions d cross join jsonb_array_elements(input->'questions') with ordinality x(value,ordinality)
      cross join lateral (select case when action='append' then x.value else x.value->'question' end metadata_doc) a
      cross join lateral (select metadata_doc->'metadata' metadata) q
      where d.revision_id=target and q.metadata->>d.filter_key is not null
      group by d.filter_key,d.label,(q.metadata->>d.filter_key) collate "C"
    ) inferred group by inferred.filter_key,inferred.label loop
    perform private.qs_merge_declarations(target,jsonb_build_array(item));
  end loop;
  if action='append' and (input?'title' or input?'settings') then raise exception 'L’aggiunta conserva le impostazioni del gruppo.' using errcode='22023'; end if;
  if input?'title' or input?'settings' then
    update public.edition_revisions set title=coalesce(input->>'title',title),settings=coalesce(input->'settings',settings),edited_by=actor where id=target;
  end if;
  perform private.qs_check_draft_structure(target);
  select generation into g from private.revision_storage where revision_id=target;
  insert into private.import_batches(edition_id,operation_id,revision_id,actor_id,action,raw_sha256,request_sha256,origin,base_generation,result_generation,inserted_count)
    values(eid,op,target,actor,action,raw,h,input->>'origin',expected,g,total);
  return jsonb_build_object('revisionId',target,'generation',g,'inserted',total,'replayed',false);
end;
$$;

-- Protected keyset reader. No public reader ever calls this function.
create function private.qs_admin_page(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target uuid:=(input->>'revisionId')::uuid; expected bigint:=(input->>'generation')::bigint;
  after_pos bigint:=(input->>'after')::bigint; cap integer:=coalesce((input->>'limit')::integer,100);
  prefix text:=coalesce(input->>'search',''); field text:=coalesce(input->>'field','id'); filters jsonb:=coalesce(input->'filters','{}');
  row record; items jsonb:='[]'; item jsonb; size integer:=0; last_pos bigint; more boolean:=false;
begin
  perform private.qs_admin();
  if cap not between 1 and 100 or length(prefix)>120 or field not in ('id','prompt') or jsonb_typeof(filters)<>'object'
    or filters-array['category','verb','tense','person','polarity','pronounVariant','subtopic']<>'{}' or octet_length(input::text)>16384 then raise exception 'Pagina non valida.' using errcode='22023'; end if;
  if not exists(select 1 from private.revision_storage s join public.edition_revisions r on r.id=s.revision_id
    where s.revision_id=target and s.generation=expected and (s.backend='legacy' and s.state='ready' or
      s.backend='versions' and exists(select 1 from private.draft_copy_jobs j where j.revision_id=target and j.state='complete'))) then raise exception 'Anteprima modificata o incompleta.' using errcode='40001'; end if;
  for row in select m.position,m.version_id from private.revision_question_memberships m join private.question_versions v using(version_id)
    where m.revision_id=target and (after_pos is null or m.position>after_pos)
      and (prefix='' or (field='id' and left(v.question_id,120) collate "C">=prefix collate "C" and left(v.question_id,120) collate "C"<(prefix||chr(1114111)) collate "C" and left(v.question_id,length(prefix))=prefix)
        or (field='prompt' and left(v.prompt,120) collate "C">=prefix collate "C" and left(v.prompt,120) collate "C"<(prefix||chr(1114111)) collate "C" and left(v.prompt,length(prefix))=prefix))
      and (not(filters?'verb') or (m.verb=filters->>'verb' and private.qs_hash(m.verb)=private.qs_hash(filters->>'verb')))
      and (not(filters?'tense') or (m.tense=filters->>'tense' and private.qs_hash(m.tense)=private.qs_hash(filters->>'tense')))
      and (not(filters?'polarity') or (m.polarity=filters->>'polarity' and private.qs_hash(m.polarity)=private.qs_hash(filters->>'polarity')))
      and (not(filters?'person') or (m.person=filters->>'person' and private.qs_hash(m.person)=private.qs_hash(filters->>'person')))
      and (not(filters?'category') or (m.category=filters->>'category' and private.qs_hash(m.category)=private.qs_hash(filters->>'category')))
      and (not(filters?'subtopic') or (m.subtopic=filters->>'subtopic' and private.qs_hash(m.subtopic)=private.qs_hash(filters->>'subtopic')))
      and (not(filters?'pronounVariant') or m.pronoun_variant=filters->>'pronounVariant')
      order by m.position limit cap+1 loop
    item:=jsonb_build_object('position',row.position,'version',row.version_id,'question',private.qs_question_document(row.version_id));
    size:=size+octet_length(item::text);
    if jsonb_array_length(items)>=cap or (jsonb_array_length(items)>0 and size>524288) then more:=true; exit; end if;
    if size>2097152 then raise exception 'Domanda troppo grande per l’anteprima.' using errcode='54000'; end if;
    items:=items||jsonb_build_array(item); last_pos:=row.position;
  end loop;
  return jsonb_build_object('items',items,'after',case when more then last_pos end,'generation',expected,'revisionId',target);
end;
$$;

create function public.qs_preview_page(input jsonb) returns jsonb
language sql stable security definer set search_path='' set statement_timeout='15s' as $$ select private.qs_admin_page(input); $$;

create function public.qs_import_status(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare actor uuid; job private.draft_copy_jobs; receipt private.import_batches;
begin
  actor:=private.qs_admin();
  if octet_length(input::text)>16384 then raise exception 'Richiesta non valida.' using errcode='22023'; end if;
  select * into job from private.draft_copy_jobs where edition_id=(input->>'groupId')::uuid and operation_id=(input->>'operationId')::uuid and actor_id=actor;
  if found then return jsonb_build_object('revisionId',job.revision_id,'state',job.state,'step',job.step,'processed',job.processed,'generation',(select generation from private.revision_storage where revision_id=job.revision_id)); end if;
  select * into receipt from private.import_batches where edition_id=(input->>'groupId')::uuid and operation_id=(input->>'operationId')::uuid and actor_id=actor;
  if not found then raise exception 'Operazione non disponibile.' using errcode='P0002'; end if;
  return jsonb_build_object('revisionId',receipt.revision_id,'state','committed','generation',receipt.result_generation,'inserted',receipt.inserted_count);
end;
$$;

-- Intentionally permanent closed boundary in this release. Later activation
-- requires reviewed forward SQL, not a request/GUC/environment toggle.
create function private.qs_writes_closed() returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
begin
  perform private.qs_admin();
  raise exception 'Importazione scalabile non ancora attivata.' using errcode='55000';
end;
$$;
create function public.qs_begin_draft(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;
create function public.qs_copy_draft_page(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;
create function public.qs_apply_batch(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;
create function public.qs_edit_items(input jsonb) returns jsonb language sql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$ select private.qs_writes_closed(); $$;

do $$ declare routine regprocedure; begin
  for routine in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='private' and p.proname in ('qs_admin','qs_admin_draft','qs_membership_digest','qs_import_begin','qs_import_copy','qs_merge_declarations','qs_check_draft_structure','qs_import_apply','qs_admin_page','qs_writes_closed'))
      or (n.nspname='public' and p.proname in ('qs_preview_page','qs_import_status','qs_begin_draft','qs_copy_draft_page','qs_apply_batch','qs_edit_items')) loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',routine);
  end loop;
end $$;
grant execute on function public.qs_preview_page(jsonb),public.qs_import_status(jsonb),public.qs_begin_draft(jsonb),public.qs_copy_draft_page(jsonb),public.qs_apply_batch(jsonb),public.qs_edit_items(jsonb) to authenticated;

create function public.qs_admin_context(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare result jsonb;
begin
  perform private.qs_admin();
  select jsonb_build_object('revisionId',r.id,'groupId',e.id,'activeRevisionId',e.active_revision_id,
    'backend',coalesce(s.backend,'legacy'),'generation',s.generation,'title',r.title,'status',r.status,
    'settings',r.settings,'number',e.number,'quiz',jsonb_strip_nulls(jsonb_build_object('slug',q.slug,'title',q.title,'description',q.description,'level',q.level)),
    'copyState',j.state,'step',j.step,'processed',j.processed,'total',j.source_count,
    'operationId',case when j.actor_id=auth.uid() then j.operation_id end,
    'questionCount',case when s.backend='versions' then (select count(*) from private.revision_question_memberships where revision_id=r.id) end)
    into result from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
    left join private.revision_storage s on s.revision_id=r.id left join private.draft_copy_jobs j on j.revision_id=r.id where r.id=target;
  if result is null then raise exception 'Revisione non disponibile.' using errcode='P0002'; end if;
  if octet_length(result::text)>131072 then raise exception 'Intestazione troppo grande.' using errcode='54000'; end if;
  return result;
end;
$$;

-- All administrative secondary lists are separate bounded pages. Coverage is
-- informational and computed from memberships, never a publication certificate.
create function public.qs_admin_metadata(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target uuid:=(input->>'revisionId')::uuid; expected bigint:=(input->>'generation')::bigint;
  kind text:=input->>'kind'; cap integer:=coalesce((input->>'limit')::integer,100);
  after_pos bigint:=(input->>'after')::bigint; after_key text:=input->>'afterKey'; key text:=input->>'key';
  row record; result jsonb:='[]'; item jsonb; next_pos bigint; next_key text; bytes integer:=0; more boolean:=false;
begin
  perform private.qs_admin();
  if cap not between 1 and 100 or octet_length(input::text)>16384 or kind not in ('definitions','values','history','coverage') then raise exception 'Pagina non valida.' using errcode='22023'; end if;
  if not exists(select 1 from private.revision_storage s where revision_id=target and generation=expected and
    (backend='legacy' and state='ready' or backend='versions' and exists(select 1 from private.draft_copy_jobs j where j.revision_id=s.revision_id and j.state='complete'))) then raise exception 'Revisione modificata o incompleta.' using errcode='40001'; end if;
  for row in
    with blocks as (
      select distinct jsonb_build_array(verb,tense,polarity) block from private.revision_question_memberships where revision_id=target and verb is not null
      union
      select jsonb_build_array(v.value,t.value,p.polarity) from private.revision_filter_values v
        join private.revision_filter_values t on t.revision_id=v.revision_id and t.filter_key='tense'
        cross join lateral (select unnest(case when t.value='imperativo' then array['affirmative','negative'] else array[null::text] end) polarity) p
      where v.revision_id=target and v.filter_key='verb' and not(t.value='imperativo' and lower(v.value) in ('potere','dovere','bastare','appartenere'))
    ), data as (
      select d.position p,null::text k,to_jsonb(d)-'revision_id' data from private.revision_filter_definitions d where kind='definitions' and revision_id=target
      union all
      select v.position,null,to_jsonb(v)-array['revision_id','value_hash'] from private.revision_filter_values v where kind='values' and revision_id=target and filter_key=key
      union all
      select r.number::bigint,null,jsonb_build_object('id',r.id,'number',r.number,'title',r.title,'status',r.status,'publishedAt',r.published_at) from public.edition_revisions r
        where kind='history' and r.edition_id=(select edition_id from private.revision_storage where revision_id=target)
      union all
      select 0,block::text,jsonb_build_object('block',block,'counts',coalesce((select jsonb_object_agg(slot,n) from
        (select coalesce(person,'single') slot,count(*) n from private.revision_question_memberships where revision_id=target and verb is not null
          and private.qs_hash(verb)=private.qs_hash(block->>0) and verb=block->>0
          and private.qs_hash(tense)=private.qs_hash(block->>1) and tense=block->>1
          and private.qs_hash(polarity) is not distinct from private.qs_hash(block->>2) and polarity is not distinct from block->>2 group by person) x),'{}'),
        'required',case when block->>1 in ('gerundio','participio passato') then '["single"]'::jsonb when block->>1='imperativo' then '["tu","Lei","noi","voi"]'::jsonb else '["io","tu","lui/lei","noi","voi","loro"]'::jsonb end)
      from blocks where kind='coverage'
    ) select * from data where (after_pos is null or p>after_pos) and (after_key is null or k collate "C">after_key collate "C") order by p,k collate "C" limit cap+1
  loop
    item:=row.data; bytes:=bytes+octet_length(item::text);
    if jsonb_array_length(result)>=cap or bytes>130000 then
      if jsonb_array_length(result)=0 then raise exception 'Valore troppo grande.' using errcode='54000'; end if;
      more:=true; exit;
    end if;
    result:=result||jsonb_build_array(item); next_pos:=row.p; next_key:=row.k;
  end loop;
  return jsonb_build_object('items',result,'after',case when more and kind<>'coverage' then next_pos end,'afterKey',case when more and kind='coverage' then next_key end,'generation',expected);
end;
$$;
revoke all on function public.qs_admin_context(uuid),public.qs_admin_metadata(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_admin_context(uuid),public.qs_admin_metadata(jsonb) to authenticated;

create function public.qs_check_batch(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target uuid:=(input->>'revisionId')::uuid; row record; issues jsonb:='[]'; warnings jsonb:='[]';
  start_at integer:=coalesce((input->>'after')::integer,0); input_offset integer:=coalesce((input->>'offset')::integer,0); bytes integer:=0; next_at integer; item jsonb;
begin
  perform private.qs_admin();
  if octet_length(private.qs_canonical(input))>2097152 or jsonb_typeof(input->'questions') is distinct from 'array'
    or jsonb_array_length(input->'questions') not between 1 and 5000 or start_at<0 or input_offset not between 0 and 5000 then raise exception 'Lotto non valido.' using errcode='22023'; end if;
  if not exists(select 1 from private.revision_storage s join private.draft_copy_jobs j using(revision_id)
    where s.revision_id=target and s.generation=(input->>'generation')::bigint and s.backend='versions' and j.state='complete') then raise exception 'Bozza modificata.' using errcode='40001'; end if;
  for row in select q,n-1 idx from jsonb_array_elements(input->'questions') with ordinality x(q,n) where n-1>=start_at order by n limit 101 loop
    if row.idx>=start_at+100 then next_at:=row.idx; exit; end if;
    if exists(select 1 from private.revision_question_memberships where revision_id=target and question_id=row.q->>'id') then
      item:=jsonb_build_object('path','questions['||(row.idx+input_offset)||'].id','message','Identificatore già presente nel gruppo. Nessuna domanda sostituita.');
      issues:=issues||jsonb_build_array(item);
    elsif exists(select 1 from private.question_versions v join private.revision_question_memberships m using(version_id)
      where m.revision_id=target and v.edition_id=m.edition_id and md5(lower(private.qs_trim(v.prompt)))=md5(lower(private.qs_trim(row.q->>'prompt')))
        and lower(private.qs_trim(v.prompt))=lower(private.qs_trim(row.q->>'prompt'))) then
      item:=jsonb_build_object('path','questions['||(row.idx+input_offset)||'].prompt','message','Testo coincidente: verifica la possibile duplicazione. Le domande distinte saranno conservate.');
      warnings:=warnings||jsonb_build_array(item);
    end if;
    bytes:=octet_length(issues::text)+octet_length(warnings::text);
    if bytes>128000 then raise exception 'Rapporto troppo grande.' using errcode='54000'; end if;
  end loop;
  return jsonb_build_object('errors',issues,'warnings',warnings,'after',next_at);
end;
$$;
create function public.qs_batch_receipt(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare actor uuid; receipt private.import_batches;
begin
  actor:=private.qs_admin();
  if octet_length(private.qs_canonical(input))>2097152 then raise exception 'Lotto troppo grande.' using errcode='22023'; end if;
  select * into receipt from private.import_batches where edition_id=(input->>'groupId')::uuid and operation_id=(input->>'operationId')::uuid;
  if not found then return null; end if;
  if receipt.actor_id is distinct from actor or receipt.request_sha256 is distinct from private.qs_hash(private.qs_canonical(input)) then raise exception 'Operazione in conflitto.' using errcode='40001'; end if;
  return jsonb_build_object('revisionId',receipt.revision_id,'generation',receipt.result_generation,'inserted',receipt.inserted_count,'replayed',true);
end;
$$;
revoke all on function public.qs_check_batch(jsonb),public.qs_batch_receipt(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_check_batch(jsonb),public.qs_batch_receipt(jsonb) to authenticated;

create function public.qs_export_part(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare page jsonb; context jsonb; doc jsonb; declarations jsonb; result jsonb;
begin
  perform private.qs_admin();
  page:=private.qs_admin_page(input); context:=public.qs_admin_context((input->>'revisionId')::uuid);
  select coalesce(jsonb_agg(f order by position),'[]') into declarations from (
    select d.position,jsonb_build_object('key',d.filter_key,'label',d.label,'values',jsonb_agg(v.value order by v.position)) ||
      case when d.labels_present then jsonb_build_object('labels',coalesce(jsonb_agg(jsonb_build_object('value',v.value,'label',v.display_label) order by v.label_position) filter(where v.display_label is not null),'[]')) else '{}'::jsonb end f
      from private.revision_filter_definitions d join private.revision_filter_values v using(revision_id,filter_key)
      where d.revision_id=(input->>'revisionId')::uuid and exists(select 1 from jsonb_array_elements(page->'items') x where x->'question'->'metadata'->>d.filter_key=v.value)
      group by d.position,d.filter_key,d.label,d.labels_present
  ) x;
  doc:=jsonb_build_object('schemaVersion',1,'quiz',context->'quiz','edition',jsonb_build_object('number',context->'number','title',context->'title','settings',context->'settings'),
    'filters',declarations,'questions',coalesce((select jsonb_agg(x->'question' order by (x->>'position')::bigint) from jsonb_array_elements(page->'items') x),'[]'));
  if octet_length(doc::text)>2097152 then raise exception 'Parte troppo grande: riduci la pagina.' using errcode='54000'; end if;
  result:=jsonb_build_object('document',doc,'after',page->'after','generation',page->'generation','revisionId',input->'revisionId');
  return result;
end;
$$;
revoke all on function public.qs_export_part(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_export_part(jsonb) to authenticated;

-- Old invoker processes cannot create an unregistered legacy replacement in a
-- versions group, nor copy a versions source through the legacy lifecycle RPC.
-- Owner-only new implementations bypass RLS normally; no bypass flag is added.
create function public.qs_legacy_group_writable(target uuid) returns boolean
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
  select coalesce(private.is_admin(),false) and not exists(select 1 from private.revision_storage where edition_id=target and backend='versions')
$$;
revoke all on function public.qs_legacy_group_writable(uuid) from public,anon,authenticated,service_role;
grant execute on function public.qs_legacy_group_writable(uuid) to authenticated;
create policy qs_legacy_revision_insert on public.edition_revisions as restrictive for insert to authenticated
  with check (public.qs_legacy_group_writable(edition_id));
create policy qs_legacy_copy_source on public.edition_lifecycle_metadata as restrictive for insert to authenticated
  with check (copied_from_revision_id is null or public.qs_legacy_group_writable(
    (select edition_id from public.edition_revisions where id=copied_from_revision_id)));
