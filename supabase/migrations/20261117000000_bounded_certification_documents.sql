-- S-QS-08 P2: page exact lightweight identities before protected reconstruction.
-- Preserve complete validation, page identity, cursor/byte bounds and independent
-- attestation reconstruction. CREATE OR REPLACE preserves owner and revoked ACL.
-- No attestation/digest/coverage/publication/privilege/deadline change.
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function private.qs_cert_page(input jsonb) returns jsonb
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
   select key,document,null::uuid version_id from declarations
   union all
   select to_jsonb(m.position),jsonb_build_object('id',m.question_id),m.version_id
   from (
    select position,question_id,version_id from private.revision_question_memberships
    where p.phase='questions' and revision_id=target
     and (p.cursor is null or position>(p.cursor#>>'{}')::bigint)
     and (p.cursor is null or to_jsonb(position)>p.cursor)
    order by position limit cap+1
   ) m
   union all
   select work_key,jsonb_build_object('candidateCount',candidate_count,'requiredCount',required_count),null::uuid
   from private.qs_cert_slots(case when p.phase='coverage' then target end,p.cursor,cap+1) where p.phase='coverage'
  ) select * from work where p.cursor is null or key>p.cursor order by key limit cap+1
 loop
  -- Count lookahead needs only an identity. Byte lookahead needs at most one
  -- additional document. Never reconstruct the rest of the revision to sort it.
  if jsonb_array_length(items)>=cap then exhausted:=false;exit; end if;
  if p.phase='questions' then
   row.document:=row.document||jsonb_build_object('document',private.qs_question_document(row.version_id));
  end if;
  item:=jsonb_build_object('key',row.key,'document',row.document);
  if used+octet_length(item::text)>520000 and jsonb_array_length(items)>0 then exhausted:=false;exit; end if;
  if octet_length(item::text)>2097152 then raise exception 'Elemento troppo grande per la certificazione.' using errcode='54000'; end if;
  items:=items||jsonb_build_array(item);used:=used+octet_length(item::text);next_cursor:=row.key;
 end loop;
 end if;
 return jsonb_build_object('status','running','step',p.step,'phase',p.phase,'items',items,'cursor',next_cursor,'exhausted',exhausted,
  'pageHash',encode(private.qs_hash(private.qs_canonical(jsonb_build_object('phase',p.phase,'cursor',p.cursor,'items',items,'exhausted',exhausted))),'hex'));
end $$;
