-- Read-only import progress from existing memberships, receipts and certificates.
create function private.qs_admin_import_overview(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare
  actor uuid; candidate record; active record; batch jsonb; changes jsonb;
  active_count bigint; draft_count bigint; certification text; validation_state text;
begin
  actor := private.qs_admin();
  select r.id,r.status,r.title,r.number as revision_number,r.edition_id,
    e.active_revision_id,e.display_name,e.visibility,q.primary_category,s.generation,s.backend,j.state as copy_state
  into candidate from public.edition_revisions r
  join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
  left join private.revision_storage s on s.revision_id=r.id
  left join private.draft_copy_jobs j on j.revision_id=r.id where r.id=target;
  if not found then raise exception 'Revisione non disponibile.' using errcode='P0002'; end if;

  select r.number,r.title,s.state,s.verified_count into active from public.edition_revisions r
  left join private.revision_storage s on s.revision_id=r.id where r.id=candidate.active_revision_id;
  if candidate.active_revision_id is not null then
    active_count := case when active.state='ready' then active.verified_count else
      (select count(*) from public.revision_questions where revision_id=candidate.active_revision_id) end;
  end if;
  if candidate.status='draft' and candidate.copy_state='complete' then
    select count(*) into draft_count from private.revision_question_memberships where revision_id=target;
    if candidate.active_revision_id is null then
      changes := jsonb_build_object('added',draft_count,'retained',0,'modified',0,'removed',0);
    elsif active.state='ready' then
      -- Compare only same-group stable IDs and exact immutable version references.
      select jsonb_build_object('added',count(*) filter (where p.question_id is null),
        'retained',count(*) filter (where p.version_id=d.version_id),
        'modified',count(*) filter (where p.version_id<>d.version_id),
        'removed',count(*) filter (where d.question_id is null)) into changes
      from (select question_id,version_id from private.revision_question_memberships where revision_id=candidate.active_revision_id) p
      full join (select question_id,version_id from private.revision_question_memberships where revision_id=target) d using(question_id);
    end if;
  end if;
  select jsonb_build_object('inserted',b.inserted_count,'generation',b.result_generation) into batch
  from private.import_batches b where b.revision_id=target and b.action='append'
  order by b.result_generation desc,b.committed_at desc,b.operation_id desc limit 1;
  select case when p.actor_id=actor then 'own' else 'other' end,v.status into certification,validation_state
  from private.certification_progress p join private.revision_validation v using(revision_id,generation,rule_version)
  where p.rule_version='question-storage-v1' and p.revision_id=target and p.generation=candidate.generation;

  return jsonb_build_object('generation',candidate.generation,'activeRevisionId',candidate.active_revision_id,
    'status',candidate.status,'groupName',coalesce(candidate.display_name,active.title,candidate.title),'category',candidate.primary_category,
    'visibility',candidate.visibility,'revisionNumber',candidate.revision_number,'draftCount',draft_count,
    'publication',case when candidate.active_revision_id is not null then
      jsonb_build_object('number',active.number,'title',active.title,'count',active_count) end,
    'lastBatch',batch,'changes',changes,'certification',coalesce(certification,'none'),'validationState',validation_state);
end $$;
revoke all on function private.qs_admin_import_overview(uuid) from public,anon,authenticated,service_role;

-- Initialization creates its own UUID. Recover by the existing exact job hash
-- only for the actor who created this group with this original import intent.
create function private.qs_admin_initial_import_receipt(input jsonb) returns uuid
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare actor uuid; result uuid;
begin
  actor := private.qs_admin();
  if jsonb_typeof(input) is distinct from 'object' or input->>'action' is distinct from 'new-edition'
    or input-array['document','action','origin','fingerprint']<>'{}' or octet_length(private.qs_canonical(input))>2097152 then
    raise exception 'Richiesta non valida.' using errcode='22023';
  end if;
  select r.id into result from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    join public.edition_revisions r on r.edition_id=e.id join private.draft_copy_jobs j on j.revision_id=r.id
    where q.slug=input->'document'->'quiz'->>'slug' and e.number::text=input->'document'->'edition'->>'number'
      and r.number=1 and j.state='complete' and j.actor_id=actor
      and j.request_hash=private.qs_hash(private.qs_canonical(input));
  return result;
end $$;
revoke all on function private.qs_admin_initial_import_receipt(jsonb) from public,anon,authenticated,service_role;

-- Keep the existing authenticated metadata routine and its ACL. All former
-- modes retain their query shape, limits, and generation checks.
create or replace function public.qs_admin_metadata(input jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target uuid:=(input->>'revisionId')::uuid; expected bigint:=(input->>'generation')::bigint;
  kind text:=input->>'kind'; cap integer:=coalesce((input->>'limit')::integer,100);
  after_pos bigint:=(input->>'after')::bigint; after_key text:=input->>'afterKey'; key text:=input->>'key';
  row record; result jsonb:='[]'; item jsonb; next_pos bigint; next_key text; bytes integer:=0; more boolean:=false;
begin
  perform private.qs_admin();
  if kind='import-overview' then
    if target is null or input-array['kind','revisionId']<>'{}' or octet_length(input::text)>16384 then
      raise exception 'Richiesta non valida.' using errcode='22023'; end if;
    return private.qs_admin_import_overview(target);
  elsif kind='initial-import-receipt' then
    if input-array['kind','intent']<>'{}' or not input?'intent' then
      raise exception 'Richiesta non valida.' using errcode='22023'; end if;
    return to_jsonb(private.qs_admin_initial_import_receipt(input->'intent'));
  end if;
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
notify pgrst,'reload schema';
