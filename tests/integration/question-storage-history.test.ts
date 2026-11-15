import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { beforeAll,afterAll,it,expect,vi } from 'vitest';
import type { Client } from 'pg';
vi.mock('server-only',()=>({}));
import { startAttempt } from '../../lib/attempts/start';
import { submitAttempt } from '../../lib/attempts/submit';
import { newAnonymousSession } from '../../lib/attempts/envelope';
import { setup,copyRevision,certify,finish,original } from '../fixtures/question-storage-backfill';
import { historicalFixture,grading,save,forwardDatabase,historyMigration } from '../fixtures/question-storage-history';
let db:Client;
beforeAll(async()=>{db=await setup();});afterAll(async()=>{await db?.end();});
it('keeps an old real guest envelope and both revision keys exact before population, during copy and after certification',async()=>{
  const f=await historicalFixture(db),session=newAnonymousSession();
  const client=createClient(process.env.TEST_SUPABASE_URL!,process.env.TEST_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false}});
  const attempt=await startAttempt(client,{editionId:f.edition,filters:{}},session);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|version_id|content_hash|Spiegazione/);
  const input={envelope:attempt.envelope,answers:attempt.questions.map(q=>({questionId:q.id,answer:q.id==='Text'?'  È  L’AMICA  ':'a'}))};
  const before=await submitAttempt(input,session);expect(before).toMatchObject({correct:2,total:2});
  const oldKeys=await grading(db,f.edition,f.revision),newKeys=await grading(db,f.edition,f.draft);
  expect(oldKeys).not.toEqual(newKeys);
  await db.query('update public.quiz_editions set active_revision_id=$1 where id=$2',[f.draft,f.edition]);
  await copyRevision(db,f.revision,1);
  expect(await submitAttempt(input,session)).toEqual(before);
  for(const r of [f.revision,f.draft]) {await copyRevision(db,r);await finish(db,await certify(db,r));}
  const baseline=await original(db);
  expect(await grading(db,f.edition,f.revision)).toEqual(oldKeys);expect(await grading(db,f.edition,f.draft)).toEqual(newKeys);
  for(const r of [f.revision,f.draft]) {
    const version=(await db.query('select * from private.qs_version_attempt_items($1,$2,$3)',[f.edition,r,['Text','Choice']])).rows;
    expect(version.map(q=>q.question_id)).toEqual(['Text','Choice']);
    expect(version[0].accepted_answers).toEqual(r===f.revision?['è l’amica'," è  l'amica "]:['nuova','nuove']);
  }
  expect(await submitAttempt(input,session)).toEqual(before);
  expect(await original(db)).toEqual(baseline);
  const versions=(await db.query("select version_id from private.revision_question_memberships where edition_id=$1 and question_id='Text'",[f.edition])).rows;
  expect(new Set(versions.map(v=>v.version_id)).size).toBe(2);
});
it('preserves complete and entirely unanswered saved rows, historical outcomes and replay through certification',async()=>{
  const f=await historicalFixture(db),learner='10000000-0000-4000-8000-000000000002';
  const complete=await save(db,f.edition,f.revision,learner),blank=await save(db,f.edition,f.revision,learner,true);
  const before=(await db.query('select to_jsonb(a) row from public.attempts a where id=any($1::uuid[]) order by id',[[complete.id,blank.id]])).rows;
  const answers=(await db.query('select * from public.attempt_answers where attempt_id=any($1::uuid[]) order by attempt_id,position',[[complete.id,blank.id]])).rows;
  await copyRevision(db,f.revision);await finish(db,await certify(db,f.revision));
  for(const saved of [complete,blank]) await db.query('select public.save_graded_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9)',saved.args);
  expect((await db.query('select to_jsonb(a) row from public.attempts a where id=any($1::uuid[]) order by id',[[complete.id,blank.id]])).rows).toEqual(before);
  expect((await db.query('select * from public.attempt_answers where attempt_id=any($1::uuid[]) order by attempt_id,position',[[complete.id,blank.id]])).rows).toEqual(answers);
  await db.query('begin');
  try {
    await db.query("set local role authenticated");await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:learner,role:'authenticated'})]);
    for(const saved of [complete,blank]) {
      const result=(await db.query('select public.get_my_attempt($1) result',[saved.id])).rows[0].result;
      expect(result.correct_count).toBe(saved===blank?0:2);expect(result.items.map((x:{answer:string})=>x.answer)).toEqual(saved.items.map(x=>x.answer));
      expect(result.items[0].correct_answers).toEqual(['è l’amica'," è  l'amica "]);
    }
  } finally {await db.query('rollback');}
});
it('applies only the forward compatibility migration to populated history without changing rows, FKs, RLS or grants',async()=>{
  const f=await forwardDatabase(db);
  try {
    const before=await original(f.db);
    await f.db.query('begin');await f.db.query(readFileSync(`supabase/migrations/${historyMigration}`,'utf8'));await f.db.query('commit');
    const after=await original(f.db);
    for(const key of ['data','policies','constraints','grants'] as const) expect(after[key]).toEqual(before[key]);
    const changed=['get_attempt_grading_items','save_graded_attempt','get_my_attempt'];
    const retained=before.functions.filter(x=>!changed.includes(x.pg_get_functiondef?.match(/FUNCTION public\.(\w+)/)?.[1]));
    expect(after.functions.filter(x=>retained.some(b=>b.oid===x.oid))).toEqual(retained);
    expect((await f.db.query("select count(*)::int n from private.revision_storage")).rows[0].n).toBe(0);
    expect(await grading(f.db,'30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',['andare-1'])).not.toBeNull();
  } finally {await f.close();}
},60000);
