import { beforeAll,afterAll,it,expect } from 'vitest';
import type { Client } from 'pg';
import { setup,copyRevision,certify,finish,fixture } from '../fixtures/question-storage-backfill';
import { foundationFixture,denied,put,question,member } from '../fixtures/question-storage';
import { historicalFixture,save } from '../fixtures/question-storage-history';
let db:Client;
beforeAll(async()=>{db=await setup();});afterAll(async()=>{await db?.end();});
it('denies raw protected reads, helper execution, historical mutations and activation for actual roles and all seeded account states',async()=>{
  const f=await historicalFixture(db);await copyRevision(db,f.revision);await finish(db,await certify(db,f.revision));
  const saved=await save(db,f.edition,f.revision,'10000000-0000-4000-8000-000000000002');
  for(const role of ['anon','authenticated','service_role']) for(const n of (role==='authenticated'?[1,2,3,4,5,6,7]:[0])) {
    await db.query('begin');
    try {
      await db.query(`set local role ${role}`);
      await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role,sub:n?`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`:undefined})]);
      for(const helper of ['qs_attempt_items','qs_version_attempt_items']) await denied(db,`select * from private.${helper}($1,$2,$3)`,[f.edition,f.revision,['Text']], '42501');
      for(const table of ['question_versions','question_version_keys','revision_question_memberships','revision_storage']) {
        await denied(db,`select * from private.${table}`,[],'42501');
        await denied(db,`update private.${table} set edition_id=edition_id`,[],'42501');
      }
      await denied(db,"update public.attempt_answers set response='manomessa' where attempt_id=$1",[saved.id],'42501');
      if(role!=='service_role') await denied(db,'select public.get_attempt_grading_items($1,$2,$3)',[f.edition,f.revision,['Text']],'42501');
    } finally {await db.query('rollback');}
  }
  const rows=(await db.query(`select p.proname,p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'execute') anon,
    has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service
    from pg_proc p where p.oid in ('private.qs_attempt_items(uuid,uuid,text[])'::regprocedure,'private.qs_version_attempt_items(uuid,uuid,text[])'::regprocedure)`)).rows;
  expect(rows).toHaveLength(2);for(const r of rows){expect(r).toMatchObject({prosecdef:true,anon:false,authenticated:false,service:false});expect(r.proconfig).toContain('search_path=""');expect(r.proconfig).toContain('statement_timeout=15s');}
});
it('permits only the approved owner history and preserves post-certification authorization',async()=>{
  const f=await historicalFixture(db);await copyRevision(db,f.revision);await finish(db,await certify(db,f.revision));
  const saved=await save(db,f.edition,f.revision,'10000000-0000-4000-8000-000000000002');
  for(const n of [1,2,3,4,5,6,7]) {
    await db.query('begin');
    try {
      await db.query('set local role authenticated');
      await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:'authenticated',sub:`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`})]);
      if(n===2) expect((await db.query('select public.get_my_attempt($1) result',[saved.id])).rows[0].result.items).toHaveLength(2);
      else if(n===3) expect((await db.query('select public.get_my_attempt($1) result',[saved.id])).rows[0].result).toBeNull();
      else await denied(db,'select public.get_my_attempt($1)',[saved.id],'42501');
    } finally {await db.query('rollback');}
  }
});
it('fails on absent, duplicate, foreign and unready version references; registry and publication guards remain closed',async()=>{
  const f=await historicalFixture(db);await copyRevision(db,f.revision);await finish(db,await certify(db,f.revision));
  await db.query('begin');
  try {
    for(const ids of [['missing'],['Text','Text'],['Text','missing']]) await denied(db,'select * from private.qs_version_attempt_items($1,$2,$3)',[f.edition,f.revision,ids],ids[0]===ids[1]?'22023':'23503');
    await denied(db,'select * from private.qs_version_attempt_items($1,$2,$3)',[crypto.randomUUID(),f.revision,['Text']]);
    const version=(await db.query("select version_id from private.revision_question_memberships where revision_id=$1 and question_id='Text'",[f.revision])).rows[0].version_id;
    await denied(db,'select public.get_attempt_grading_items($1,$2,$3)',[f.edition,f.revision,[version]],'23503');
    await denied(db,"update private.revision_storage set backend='versions' where revision_id=$1",[f.revision]);
    const pending=await foundationFixture(db);
    await denied(db,'select public.get_attempt_grading_items($1,$2,$3)',[pending.edition,pending.revision,['q1']]);
    await denied(db,"update private.revision_storage set state='ready' where revision_id=$1",[pending.revision],'42501');
    await denied(db,"update public.edition_revisions set status='published',published_at=now() where id=$1",[pending.revision]);
    await denied(db,'update public.quiz_editions set active_revision_id=$1 where id=$2',[pending.revision,pending.edition]);
  } finally {await db.query('rollback');}
});
it('refuses conflicting source/version identity at certification without inventing a reference or changing legacy grading',async()=>{
  const f=await fixture(db,false);await copyRevision(db,f.revision);
  const version=await put(db,f.edition,question('Text',{metadata:{category:'articoli',subtopic:'due'},acceptedAnswers:['conflitto']}));
  await db.query("update private.revision_question_memberships set version_id=$1 where revision_id=$2 and question_id='Text'",[version,f.revision]);
  expect((await certify(db,f.revision)).equivalent).toBe(false);
  await db.query('begin');
  try {await denied(db,'select private.qs_bf_finish($1,private.qs_bf_digest($1),(select generation from private.revision_storage where revision_id=$1))',[f.revision]);}
  finally {await db.query('rollback');}
  // No mismatch is hidden by resolving a different version or an active pointer.
  expect((await db.query('select state from private.revision_storage where revision_id=$1',[f.revision])).rows[0].state).toBe('copying');
});
it('rejects same-group wrong logical ID membership and preserves immutable versions and accepted alternatives',async()=>{
  await db.query('begin');
  try {
    const f=await foundationFixture(db,'legacy');const v=await put(db,f.edition,question());await member(db,f.revision,v);
    await denied(db,"update private.revision_question_memberships set question_id='other' where revision_id=$1",[f.revision]);
    await denied(db,"update private.question_version_keys set accepted_answers=ARRAY['diversa'] where version_id=$1",[v]);
    await denied(db,'delete from private.question_versions where version_id=$1',[v]);
  } finally {await db.query('rollback');}
});
