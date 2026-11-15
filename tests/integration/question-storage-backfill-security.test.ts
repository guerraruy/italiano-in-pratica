import { afterAll,beforeAll,it,expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { openAdminAuthFixture } from '../fixtures/admin-auth';
import { install,copyRevision,certify,finish } from '../../scripts/question-storage/tool';
import { fixture } from '../fixtures/question-storage-backfill';
import { denied } from '../fixtures/question-storage';
let f:Awaited<ReturnType<typeof openAdminAuthFixture>>;
beforeAll(async()=>{f=await openAdminAuthFixture();await install(f.db);});afterAll(async()=>{await f?.close();});
it('allows only owner execution: all JWT learner/admin states and service role are denied',async()=>{
  const content=await fixture(f.db);
  const actors:Array<{role:string;id?:string;client:ReturnType<typeof f.client>}>=[{role:'anon',client:f.client()},
    {role:'service_role',client:createClient(process.env.TEST_SUPABASE_URL!,process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}})}];
  for(const role of ['student','admin']) for(const status of ['unverified','pending','approved','rejected','suspended']) {
    const user=await f.identity(role,status==='unverified'?'approved':status);
    const client=f.client();expect((await client.auth.signInWithPassword(user)).error).toBeNull();
    if(status==='unverified') await f.db.query('update auth.users set email_confirmed_at=null where id=$1',[user.id]);
    actors.push({role:'authenticated',id:user.id,client});
  }
  for(const actor of actors) {
    await f.db.query('begin');
    try {
      await f.db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:actor.role,sub:actor.id})]);
      await f.db.query(`set local role ${actor.role}`);
      await denied(f.db,'select private.qs_bf_batch($1,$2)',[content.revision,Buffer.alloc(32)],'42501');
      await denied(f.db,'select private.qs_bf_finish($1,$2,0)',[content.revision,Buffer.alloc(32)],'42501');
      await denied(f.db,'select * from private.question_version_keys',[],'42501');
      await denied(f.db,'select private.qs_bf_document($1,\'Text\')',[content.revision],'42501');
    } finally {await f.db.query('rollback');}
    expect((await actor.client.schema('private').rpc('qs_bf_batch',{target:content.revision,expected:'\\x'+'00'.repeat(32)})).error).not.toBeNull();
    if(actor.role!=='service_role' && !actor.id) {
      expect((await actor.client.from('revision_questions').select('*').eq('revision_id',content.draft)).data).toEqual([]);
      expect((await actor.client.from('revision_answer_keys').select('*').eq('revision_id',content.revision)).data??[]).toEqual([]);
    }
  }
},60000);
it('audits ownership, invoker helpers, safe definer guards, ACLs, RLS and no public entry point',async()=>{
  const routines=(await f.db.query(`select p.oid,p.proname,p.proowner,p.prosecdef,p.proconfig,
    (select relowner from pg_class where oid='private.revision_storage'::regclass) owner
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'
    and (p.proname like 'qs_bf_%' or p.proname in ('qs_child_guard','qs_registry_guard'))`)).rows;
  expect(routines.length).toBeGreaterThan(7);
  for(const r of routines) {
    expect(r.proowner).toBe(r.owner);expect(r.proconfig).toContain('search_path=""');
    if(r.proname.startsWith('qs_bf_')) expect(r.prosecdef).toBe(false);
    for(const role of ['anon','authenticated','service_role']) expect((await f.db.query("select has_function_privilege($1,$2,'execute') a",[role,r.oid])).rows[0].a).toBe(false);
  }
  expect((await f.db.query("select * from pg_proc where pronamespace='public'::regnamespace and proname like 'qs_bf_%'")).rows).toEqual([]);
  expect((await f.db.query("select * from pg_policies where schemaname='private' and tablename like 'question_version%'")).rows).toEqual([]);
});
it('rejects forged readiness and published writes, preserves immutable keys and leaves backend legacy',async()=>{
  const content=await fixture(f.db);
  await copyRevision(f.db,content.revision);
  await f.db.query('begin');
  try {
    await denied(f.db,"update private.revision_storage set state='ready',verified_digest=decode(repeat('00',32),'hex'),verified_count=2,verified_at=now() where revision_id=$1",[content.revision]);
    await denied(f.db,"update private.revision_question_memberships set position=99 where revision_id=$1",[content.revision]);
    await denied(f.db,"delete from private.revision_question_memberships where revision_id=$1",[content.revision]);
    await denied(f.db,"update private.question_version_keys set explanation='Attacco' where edition_id=$1",[content.edition]);
    await denied(f.db,"insert into private.revision_filter_definitions values($1,'category',20,'Falso',false)",[content.revision]);
    await denied(f.db,"update private.revision_storage set backend='versions' where revision_id=$1",[content.revision]);
  } finally {await f.db.query('rollback');}
  await finish(f.db,await certify(f.db,content.revision));
  expect((await f.db.query('select backend,state from private.revision_storage where revision_id=$1',[content.revision])).rows).toEqual([{backend:'legacy',state:'ready'}]);
});
it('does not prevent legacy header edits after parity; invalidates readiness without changing content',async()=>{
  const content=await fixture(f.db,false);await copyRevision(f.db,content.revision);await finish(f.db,await certify(f.db,content.revision));
  await f.db.query("update public.edition_revisions set title='Nuovo titolo' where id=$1",[content.revision]);
  expect((await f.db.query('select backend,state,verified_digest from private.revision_storage where revision_id=$1',[content.revision])).rows).toEqual([{backend:'legacy',state:'copying',verified_digest:null}]);
});
