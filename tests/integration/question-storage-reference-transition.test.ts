import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { beforeAll,afterAll,it,expect } from 'vitest';
import { connect,forwardDatabase,certifyAll,historyMigration,historicalFixture,save } from '../fixtures/question-storage-history';
import { install,certify,type Report } from '../../scripts/question-storage/tool';
import { transition } from '../../scripts/question-storage/historical-references';
import { original,copyRevision,finish } from '../fixtures/question-storage-backfill';
let pendingReport:Report,readyReport:Report;
let owner:Client,f:Awaited<ReturnType<typeof forwardDatabase>>,db:Client;
beforeAll(async()=>{owner=await connect();f=await forwardDatabase(owner);db=f.db;await db.query('begin');await db.query(readFileSync(`supabase/migrations/${historyMigration}`,'utf8'));await db.query('commit');await install(db);pendingReport=await certify(db);readyReport=await certifyAll(db);},60000);
afterAll(async()=>{await f?.close();await owner?.end();});
it('rejects incomplete, single-revision and stale certification before installing any FK',async()=>{
  const pending=pendingReport;
  await expect(transition(db,'add',pending)).rejects.toThrow('Certificazione');
  const report=readyReport;
  await expect(transition(db,'add',{...report,scope:{kind:'revision',revision:report.evidence[0].revision}})).rejects.toThrow('Certificazione');
  const draft=(await db.query("select id from public.edition_revisions where status='draft' order by id limit 1")).rows[0].id;
  await db.query("update public.edition_revisions set title=title||' aggiornata' where id=$1",[draft]);
  await expect(transition(db,'add',report)).rejects.toThrow('scaduta');
  expect((await db.query("select count(*)::int n from pg_constraint where conname='attempt_answers_membership_fk'")).rows[0].n).toBe(0);
  // Header-only change retains exact companion content, so recertify explicitly.
  const digest=(await db.query('select private.qs_bf_digest($1) d',[draft])).rows[0].d;
  // Source drift requires a fresh run; no repair of retained companion evidence.
  expect(digest).toBeInstanceOf(Buffer);
});
it('detects lost historical membership and never validates an orphaned reference',async()=>{
  // A fresh independent fixture avoids the intentionally stale source above.
  const isolated=await forwardDatabase(owner);
  try {
    await isolated.db.query('begin');await isolated.db.query(readFileSync(`supabase/migrations/${historyMigration}`,'utf8'));await isolated.db.query('commit');await install(isolated.db);
    const report=await certify(isolated.db);expect(report.equivalent).toBe(false);
    expect(report.differences.some(d=>d.path==='attemptAnswers')).toBe(true);
    await expect(transition(isolated.db,'add',report)).rejects.toThrow();
  } finally {await isolated.close();}
},60000);
it('adds and validates only the membership FK on a fully certified populated database, retaining exact legacy rows and FKs',async()=>{
  // Recreate our own secondary DB, never clean or repair the drift fixture.
  await f.close();f=await forwardDatabase(owner);db=f.db;
  await db.query('begin');await db.query(readFileSync(`supabase/migrations/${historyMigration}`,'utf8'));await db.query('commit');await install(db);
  const h=await historicalFixture(db);await save(db,h.edition,h.revision,'10000000-0000-4000-8000-000000000002',true);
  const report=await certifyAll(db),before=await original(db);
  await transition(db,'add',report);
  let fk=(await db.query("select convalidated from pg_constraint where conname='attempt_answers_membership_fk'")).rows[0];expect(fk.convalidated).toBe(false);
  await transition(db,'validate',await certify(db));
  fk=(await db.query("select convalidated from pg_constraint where conname='attempt_answers_membership_fk'")).rows[0];expect(fk.convalidated).toBe(true);
  const after=await original(db);
  expect(after.data).toEqual(before.data);expect(after.policies).toEqual(before.policies);expect(after.grants).toEqual(before.grants);expect(after.functions).toEqual(before.functions);
  expect(after.constraints.filter(c=>before.constraints.some(b=>b.oid===c.oid))).toEqual(before.constraints);
  expect(after.constraints).toHaveLength(before.constraints.length+1);
  expect((await certify(db)).equivalent).toBe(true);
  await save(db,h.edition,h.revision,'10000000-0000-4000-8000-000000000002');
  await transition(db,'add',await certify(db)); // Exact rerun is harmless.
},60000);
it('serializes equal/conflicting saves and rolls back timed-out FK operations without partial historical writes',async()=>{
  // Independent even when selected alone after the stale-certificate case.
  await f.close();f=await forwardDatabase(owner);db=f.db;
  await db.query('begin');await db.query(readFileSync(`supabase/migrations/${historyMigration}`,'utf8'));await db.query('commit');await install(db);
  const initial=await certifyAll(db);await transition(db,'add',initial);await transition(db,'validate',await certify(db));
  const h=await historicalFixture(db);
  const missing=crypto.randomUUID();
  await expect(save(db,h.edition,h.revision,'10000000-0000-4000-8000-000000000002',false,missing)).rejects.toMatchObject({code:'23503'});
  expect((await db.query('select count(*)::int n from public.attempts where id=$1',[missing])).rows[0].n).toBe(0);
  for(const id of [h.revision,h.draft]) {await copyRevision(db,id);await finish(db,await certify(db,id));}
  const other=new Client({connectionString:f.url,ssl:false});await other.connect();
  try {
    await db.query('begin');
    const first=await save(db,h.edition,h.revision,'10000000-0000-4000-8000-000000000002');
    const otherPid=(await other.query('select pg_backend_pid() pid')).rows[0].pid;
    const replay=other.query('select public.save_graded_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9)',first.args);
    let blockers:number[]=[];
    for(let n=0;n<100;n++) {
      blockers=(await db.query('select pg_blocking_pids($1) pids',[otherPid])).rows[0].pids;
      if(blockers.length) break;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    expect(blockers).toHaveLength(1);await db.query('commit');await replay;
    const conflict=[...first.args];conflict[8]=JSON.stringify(first.items.map(x=>x.questionId==='Text'?{...x,answer:'diversa'}:x));
    await expect(other.query('select public.save_graded_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9)',conflict)).rejects.toMatchObject({code:'23505'});
    expect((await db.query('select count(*)::int n from public.attempt_answers where attempt_id=$1',[first.id])).rows[0].n).toBe(2);
    const report=await certify(db);
    await other.query('begin');await other.query('lock table public.revision_questions in row exclusive mode');
    try {await expect(transition(db,'validate',report)).rejects.toMatchObject({code:'55P03'});}
    finally {await other.query('rollback');}
    expect((await db.query("select convalidated from pg_constraint where conname='attempt_answers_membership_fk'")).rows[0].convalidated).toBe(true);
    expect((await certify(db)).equivalent).toBe(true);
  } finally {await db.query('rollback');await other.end();}
},60000);
