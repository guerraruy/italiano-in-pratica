-- S-QS-08 P2: measured per-question inventory/counter write amplification.
-- Aggregate only this independently reconstructed, fully checked page. Preserve
-- all row guards, collision checks, ordered digest, errors, replay and publication.
-- Function-only replacement: no DML, privilege, trigger, FK or deadline change.
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function private.qs_cert_attest(input jsonb) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' set statement_timeout='60s' as $$
declare target uuid; g bigint;
 p private.certification_progress; page jsonb; item jsonb; doc jsonb; d jsonb; row record; m private.revision_question_memberships;
 version private.question_versions; keyrow private.question_version_keys; errors jsonb:=coalesce(input->'errors','[]');
 h bytea; phase_next text; count_now bigint; selected_count bigint; engine_now text; actor uuid; invalid boolean;
 page_dimensions text[]:=array[]::text[]; page_values text[]:=array[]::text[];
 page_checked bigint:=0; page_after bigint;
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
    page_dimensions:=array_append(page_dimensions,row.dimension);
    page_values:=array_append(page_values,row.value);
   end loop;
   page_checked:=page_checked+1; page_after:=m.position;
  elsif p.phase='coverage' then
   insert into private.revision_slot_counts(revision_id,block_kind,block_hash,block_key,slot_key,generation,candidate_count,required_count)
   values(target,item->'key'->>0,private.qs_hash(private.qs_canonical(item->'key'->1)),item->'key'->1,item->'key'->>2,g,(doc->>'candidateCount')::bigint,(doc->>'requiredCount')::integer);
   if (doc->>'candidateCount')::bigint<1 or (item->'key'->>0='impersonal-single-form' and (doc->>'candidateCount')::bigint<>1) then
    perform private.qs_cert_error(target,g,'coverage.'||(item->'key')::text,'Copertura incompleta o numero di forme impersonali non valido.'); end if;
  end if;
 end loop;
 -- Flush page-local inventory only after every original per-question check.
 -- These arrays contain at most seven contributions per returned question.
 -- Exact values stay distinct even if their hashes collide. Existing-row
 -- collisions and all generation/seal/lock checks remain in qs_derived_guard.
 if p.phase='questions' then
  if exists(select 1 from unnest(page_dimensions,page_values) c(dimension,value)
    group by dimension collate "C",private.qs_hash(value collate "C")
    having count(distinct value collate "C")>1) then
   raise exception 'Collisione del valore di inventario.' using errcode='23514';
  end if;
  insert into private.revision_inventory(revision_id,dimension,value_hash,value,generation,question_count)
  select target,dimension collate "C",private.qs_hash(value collate "C"),value collate "C",g,count(*)
  from unnest(page_dimensions,page_values) c(dimension,value)
  group by dimension collate "C",value collate "C"
  order by dimension collate "C",private.qs_hash(value collate "C"),value collate "C"
  on conflict(revision_id,dimension,value_hash) do update
   set question_count=private.revision_inventory.question_count+excluded.question_count;
 end if;
 update private.revision_validation set rolling_digest=h,
  checked_count=checked_count+page_checked,
  after_position=case when page_checked>0 then page_after else after_position end
 where revision_id=target and generation=g and rule_version='question-storage-v1';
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
