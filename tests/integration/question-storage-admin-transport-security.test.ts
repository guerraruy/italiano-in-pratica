import { afterAll, beforeAll, expect, it } from "vitest";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
let f: Awaited<ReturnType<typeof openTransportFixture>>;
beforeAll(async()=>{f=await openTransportFixture();await f.gate(true);});
afterAll(async()=>{await f?.close();});
it("requires the database gate even for the service transport and cannot change it through input",async()=>{
 await f.gate(false);
 expect((await f.rpc("capability",{})).error?.code).toBe("55000");
 await f.gate(true);
 expect((await f.rpc("capability",{enabled:true})).error?.code).toBe("22023");
 expect((await f.rpc("private.qs_publish",{})).error?.code).toBe("22023");
 expect((await f.rpc("capability",{})).data).toEqual({enabled:true});
});
it("denies direct transport and private/key/gate access to all browser roles",async()=>{
 for(const role of ['anon','authenticated'])expect((await f.db.query("select has_function_privilege($1,'public.qs_admin_transport(uuid,text,jsonb)','execute') allowed",[role])).rows[0].allowed).toBe(false);
 for(const role of ['anon','authenticated','service_role']) {
  for(const table of ['admin_transport_gate','question_version_keys','question_versions','lifecycle_intents','certification_progress'])expect((await f.db.query("select has_table_privilege($1,$2,'select,insert,update,delete') allowed",[role,`private.${table}`])).rows[0].allowed).toBe(false);
  expect((await f.db.query("select has_function_privilege($1,'private.qs_cert_attest(jsonb)','execute') allowed",[role])).rows[0].allowed).toBe(false);
 }
 expect((await f.client().rpc('qs_admin_transport',{actor_id:f.actor.id,operation:'capability',input:{}})).error?.code).toBe('42501');
 const admin=f.client();await admin.auth.signInWithPassword(f.actor);
 expect((await admin.rpc('qs_admin_transport',{actor_id:f.actor.id,operation:'capability',input:{}})).error?.code).toBe('42501');
});
it.each(['pending','approved','rejected','suspended'])('rejects learner actor %s even with a service credential',async(status)=>{
 const actor=await f.identity('student',status);
 expect((await f.rpc('capability',{},actor.id)).error?.code).toBe('42501');
});
it("checks live admin verification/revocation and scopes runs and jobs to the actor",async()=>{
 const other=await f.identity(); const draft=await f.draft();
 await f.invoke('cert-begin',{revisionId:draft.revisionId,generation:draft.generation,activeRevisionId:null});
 expect((await f.rpc('cert-status',{revisionId:draft.revisionId,generation:draft.generation},other.id)).error?.code).toBe('42501');
 expect((await f.rpc('copy',{revisionId:draft.revisionId,step:0},other.id)).error?.code).toBe('42501');
 await f.db.query("update public.profiles set approval_status='suspended' where id=$1",[other.id]);
 expect((await f.rpc('capability',{},other.id)).error?.code).toBe('42501');
 await f.db.query("update public.profiles set approval_status='approved' where id=$1",[other.id]);
 await f.db.query("update auth.users set email_confirmed_at=null where id=$1",[other.id]);
 expect((await f.rpc('capability',{},other.id)).error?.code).toBe('42501');
});
it("restores identity after success and failure within the same service transaction",async()=>{
 await f.db.query('begin');
 try {
  await f.db.query('set local role service_role');
  await f.db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true)");
  await f.db.query("select public.qs_admin_transport($1,'capability','{}')",[f.actor.id]);
  expect((await f.db.query('select auth.uid() id,auth.role() role')).rows[0]).toEqual({id:null,role:'service_role'});
  await f.db.query('savepoint failed');
  await expect(f.db.query("select public.qs_admin_transport($1,'copy','{}')",[f.actor.id])).rejects.toMatchObject({code:'22023'});
  await f.db.query('rollback to savepoint failed');
  expect((await f.db.query('select auth.uid() id,auth.role() role')).rows[0]).toEqual({id:null,role:'service_role'});
 }finally{await f.db.query('rollback');}
});
it("cannot spoof the actual invoker role with caller claims",async()=>{
 await f.db.query('begin');
 try {
  // Owner has execute, but is not the service invoker; a claim is insufficient.
  await f.db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)");
  await expect(f.db.query("select public.qs_admin_transport($1,'capability','{}')",[f.actor.id])).rejects.toMatchObject({code:'42501'});
 }finally{await f.db.query('rollback');}
});
it.each(['qs_begin_draft','qs_copy_draft_page','qs_apply_batch','qs_edit_items','qs_begin_validation','qs_publish','qs_recover'])('keeps delivered %s wrapper closed',async(name)=>{
 await f.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:f.actor.id,role:'authenticated'})]);
 await expect(f.db.query(`select public.${name}('{}')`)).rejects.toMatchObject({code:'55000'});
});

it.each([{revisionId:"invalid",generation:"0"},{revisionId:"invalid",generation:-1},{revisionId:"invalid",generation:0.5},{revisionId:"invalid",generation:9007199254740992},{revisionId:"invalid",generation:0,actorId:"forged"}])("strictly rejects malformed trusted payload %#",async(input)=>{
 expect((await f.rpc('cert-page',input)).error?.code).toBe('22023');
});
