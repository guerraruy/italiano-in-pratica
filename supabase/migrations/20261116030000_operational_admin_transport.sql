-- Dormant operational bridge. Installing this migration never activates native writes.
create table private.admin_transport_gate (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false
);
insert into private.admin_transport_gate values(true,false);
alter table private.admin_transport_gate enable row level security;
revoke all on private.admin_transport_gate from public,anon,authenticated,service_role;

create function public.qs_admin_transport(actor_id uuid, operation text, input jsonb) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='60s' set lock_timeout='5s' as $$
declare
 old_claims text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_role text:=current_setting('request.jwt.claim.role',true);
 allowed text[]; required text[]; field record; result jsonb; target uuid; g bigint;
begin
 -- Definer current_user is not the caller. Require both the actual invoker role
 -- and its verified PostgREST role claim before introducing the session actor.
 if current_setting('role',true) is distinct from 'service_role' or auth.role() is distinct from 'service_role' or actor_id is null then
  raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
 if not exists(select 1 from private.admin_transport_gate where singleton and enabled) then
  raise exception 'Gestione del nuovo archivio non ancora abilitata.' using errcode='55000'; end if;
 allowed:=case operation
  when 'begin' then array['groupId','sourceId','activeRevisionId','operationId','title','settings']
  when 'recover' then array['groupId','sourceId','activeRevisionId','operationId']
  when 'copy' then array['revisionId','step','limit']
  when 'append' then array['revisionId','groupId','generation','activeRevisionId','operationId','action','rawSha256','origin','questions','filters']
  when 'edit' then array['revisionId','groupId','generation','activeRevisionId','operationId','action','rawSha256','origin','questions','filters','title','settings']
  when 'allocate' then array['groupId','operationId','version','activeRevisionId','number','title']
  when 'allocation-status' then array['groupId','operationId']
  when 'cert-begin' then array['revisionId','generation','activeRevisionId']
  when 'cert-page' then array['revisionId','generation','limit']
  when 'cert-attest' then array['revisionId','generation','step','limit','pageHash','errors']
  when 'cert-status' then array['revisionId','generation','after']
  when 'publish' then array['revisionId','generation','activeRevisionId','ruleVersion']
  when 'unpublish' then array['groupId','version','activeRevisionId']
  when 'archive' then array['groupId','version','activeRevisionId']
  when 'delete' then array['groupId','fingerprint','confirmation']
  when 'capability' then array[]::text[]
  else null end;
 if allowed is null or jsonb_typeof(input) is distinct from 'object' or input-allowed<>'{}'::jsonb
  or octet_length(private.qs_canonical(input))>(case when operation in ('append','edit') then 2097152 when operation='cert-attest' then 131072 else 16384 end) then
  raise exception 'Richiesta non valida.' using errcode='22023'; end if;
 required:=case operation
 when 'begin' then array['groupId','sourceId','activeRevisionId','operationId']
 when 'copy' then array['revisionId','step']
 when 'append' then array['revisionId','groupId','generation','activeRevisionId','operationId','action','rawSha256','origin','questions']
 when 'edit' then array['revisionId','groupId','generation','activeRevisionId','operationId','action','rawSha256','origin','questions']
 when 'cert-page' then array['revisionId','generation']
 when 'cert-status' then array['revisionId','generation']
 else allowed end;
 if not input ?& required then raise exception 'Campi obbligatori mancanti.' using errcode='22023'; end if;
 for field in select key,value from jsonb_each(input) loop
  if field.key in ('generation','step','limit','number','after') then
   if jsonb_typeof(field.value) is distinct from 'number' then raise exception 'Numero non valido.' using errcode='22023'; end if;
   if (field.value::text)::numeric<0 or (field.value::text)::numeric>9007199254740991 or trunc((field.value::text)::numeric)<>(field.value::text)::numeric then
    raise exception 'Numero non valido.' using errcode='22023'; end if;
  elsif field.key in ('questions','filters','errors') then
   if jsonb_typeof(field.value) is distinct from 'array' then raise exception 'Elenco non valido.' using errcode='22023'; end if;
  elsif field.key='settings' then
   if jsonb_typeof(field.value) is distinct from 'object' then raise exception 'Impostazioni non valide.' using errcode='22023'; end if;
  elsif field.key in ('activeRevisionId','sourceId') and field.value='null'::jsonb then null;
  elsif jsonb_typeof(field.value) is distinct from 'string' then raise exception 'Campo non valido.' using errcode='22023';
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',actor_id::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated')::text,true);
 perform private.qs_admin();
 case operation
 when 'capability' then result:='{"enabled":true}';
 when 'begin','recover' then
  -- The broader private import primitive is not a public cross-group copier.
  if input->>'sourceId' is not null and not exists(select 1 from public.edition_revisions
   where id=(input->>'sourceId')::uuid and edition_id=(input->>'groupId')::uuid) then
   raise exception 'Origine non disponibile.' using errcode='40001'; end if;
  if operation='recover' and input->>'sourceId' is null then raise exception 'Origine richiesta.' using errcode='22023'; end if;
  -- Existing empty groups only. No public blank-group allocator.
  result:=private.qs_import_begin(input||case when operation='recover' then '{"recovery":true}'::jsonb else '{}'::jsonb end);
 when 'copy' then result:=private.qs_import_copy(input);
 when 'append','edit' then
  if input->>'action' is distinct from operation then raise exception 'Azione non valida.' using errcode='22023'; end if;
  result:=private.qs_import_apply(input);
 when 'allocate' then result:=private.qs_allocate_group(input);
 when 'allocation-status' then result:=private.qs_allocation_status(input);
 when 'cert-begin' then result:=private.qs_cert_begin(input);
 when 'cert-page' then result:=private.qs_cert_page(input);
 when 'cert-attest' then result:=private.qs_cert_attest(input);
 when 'cert-status' then
  target:=(input->>'revisionId')::uuid;g:=(input->>'generation')::bigint;
  if not exists(select 1 from private.certification_progress c where c.revision_id=target and c.generation=g and c.actor_id=auth.uid()) then
   raise exception 'Certificazione non disponibile.' using errcode='42501'; end if;
  result:=public.qs_validation_status(input);
 when 'publish' then result:=private.qs_publish(input);
 when 'unpublish','archive' then result:=to_jsonb(private.qs_manage_group(input||jsonb_build_object('operation',operation)));
 when 'delete' then result:=to_jsonb(private.qs_delete_group((input->>'groupId')::uuid,input->>'fingerprint',input->>'confirmation',false));
 else raise exception 'Operazione non valida.' using errcode='22023';
 end case;
 -- Restore even within a multi-call transaction; SET LOCAL alone is insufficient.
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
alter function public.qs_admin_transport(uuid,text,jsonb) owner to postgres;
revoke all on function public.qs_admin_transport(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.qs_admin_transport(uuid,text,jsonb) to service_role;
