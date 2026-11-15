vi.mock('server-only',()=>({}));
import { createClient } from '@supabase/supabase-js';
import { startAttempt } from '../../lib/attempts/start';
import { submitAttempt } from '../../lib/attempts/submit';
import { newAnonymousSession } from '../../lib/attempts/envelope';
import { afterAll,beforeAll,it,expect,vi } from 'vitest';
import { Client } from 'pg';
import { execFileSync } from 'node:child_process';
import { readFileSync,readdirSync,mkdtempSync,rmSync,statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install,captureLegacy } from '../../scripts/question-storage/tool';
import { setup,fixture,original,copyRevision,certify,finish } from '../fixtures/question-storage-backfill';
import { put,question } from '../fixtures/question-storage';
let db:Client;
beforeAll(async()=>{db=await setup();});afterAll(async()=>{await db?.end();});
it('preserves all original data, order, publications and drafts; reuses immutable versions and is a certified no-op on rerun',async()=>{
  const f=await fixture(db);const before=await original(db);
  // Pre-existing identical version must be reused by the source backfill.
  const reused=(await db.query('select private.qs_put_question($1,private.qs_bf_document($2,$3)) id',[f.edition,f.revision,'Text'])).rows[0].id;
  for(const id of [f.revision,f.draft]) {await copyRevision(db,id,1);const report=await certify(db,id);expect(report.differences).toEqual([]);expect(report.equivalent).toBe(true);await finish(db,report);}
  expect((await db.query('select count(*)::int n from private.question_versions where edition_id=$1',[f.edition])).rows[0].n).toBe(2);
  expect((await db.query("select distinct version_id from private.revision_question_memberships where edition_id=$1 and question_id='Text'",[f.edition])).rows).toEqual([{version_id:reused}]);
  const state=(await db.query('select * from private.revision_storage where edition_id=$1 order by revision_id',[f.edition])).rows;
  for(const id of [f.revision,f.draft]) {await copyRevision(db,id);await finish(db,await certify(db,id));}
  expect((await db.query('select * from private.revision_storage where edition_id=$1 order by revision_id',[f.edition])).rows).toEqual(state);
  expect(await original(db)).toEqual(before);
  expect(state.every(r=>r.backend==='legacy'&&r.state==='ready')).toBe(true);
});
it('retains differing key-only versions and scopes identical IDs/content to independent groups',async()=>{
  const a=await fixture(db,false),b=await fixture(db,false);
  await db.query("update public.revision_answer_keys set accepted_answers=ARRAY['alternativa'] where revision_id=$1 and question_id='Text'",[a.draft]);
  await db.query("update public.quiz_editions set visibility='archived' where id=$1",[b.edition]);
  const before=await original(db);
  for(const r of [a.revision,a.draft,b.revision]) {await copyRevision(db,r);expect((await certify(db,r)).equivalent).toBe(true);}
  const versions=(await db.query("select version_id from private.revision_question_memberships where revision_id=any($1::uuid[]) and question_id='Text'",[[a.revision,a.draft,b.revision]])).rows;
  expect(new Set(versions.map(v=>v.version_id)).size).toBe(3);
  // Other pre-existing unused versions are legal; never deleted as cleanup.
  await put(db,b.edition,question('unused'));
  expect(await original(db)).toEqual(before);
});
it('certifies every legacy seeded revision/history after bounded backfill',async()=>{
  const revisions=(await db.query("select id from public.edition_revisions where id::text like '40000000-%' order by id")).rows;
  const before=await original(db);
  for(const {id} of revisions) {await copyRevision(db,id);const report=await certify(db,id);expect(report.differences).toEqual([]);await finish(db,report);}
  expect(await original(db)).toEqual(before);
});

it('rehearses populated pre-foundation forward application and exact preservation in an owned secondary database',async()=>{
  const name=`iip_sqs03_${crypto.randomUUID().replaceAll('-','')}`;
  const ids=execFileSync('docker',['ps','-q','--filter','publish=55422'],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  expect(ids).toHaveLength(1);
  const [container]=JSON.parse(execFileSync('docker',['inspect',ids[0]],{encoding:'utf8'}));
  expect(container.Config.Labels['com.supabase.cli.project']).toMatch(/^iip-tests-[a-f0-9]{12}$/);
  expect(container.NetworkSettings.Ports['5432/tcp']).toEqual([{HostIp:'127.0.0.1',HostPort:'55422'}]);
  const platform=execFileSync('docker',['exec',ids[0],'pg_dump','-U','postgres','-d','postgres','--schema-only','--schema=auth','--schema=extensions','--no-owner','--no-privileges','--no-publications','--no-subscriptions'],{encoding:'utf8',maxBuffer:16*1024*1024});
  const trigger=/^CREATE TRIGGER create_student_profile[^;]+;\n/gm;
  expect(platform.match(trigger)).toHaveLength(1);
  await db.query(`create database "${name}"`);
  const url=new URL(process.env.TEST_DATABASE_URL!);url.pathname=`/${name}`;
  const forward=new Client({connectionString:url.href,ssl:false});
  try {
    await forward.connect();
    await forward.query(platform.replace(trigger,'').replace(/^\\(?:un)?restrict .*\n/gm,''));
    const migration='20261115010000_question_storage_foundation.sql';
    for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')&&f<migration).sort()) {
      await forward.query('begin');await forward.query(readFileSync(`supabase/migrations/${file}`,'utf8'));await forward.query('commit');
    }
    await forward.query(readFileSync('supabase/seed.sql','utf8'));
    // Foundation additive replay is already certified by 02; here rehearse the populated path through 03.
    await forward.query('begin');await forward.query(readFileSync(`supabase/migrations/${migration}`,'utf8'));await forward.query('commit');
    const f=await fixture(forward);const before=await original(forward);
    await install(forward);
    for(const {id} of (await forward.query('select id from public.edition_revisions order by id')).rows) await copyRevision(forward,id,2);
    const report=await certify(forward);expect(report.differences).toEqual([]);expect(report.equivalent).toBe(true);await finish(forward,report);
    expect(await original(forward)).toEqual(before);
    expect((await certify(forward,f.revision)).equivalent).toBe(true);
  } finally {await forward.end();await db.query(`drop database "${name}"`);}
},60000);

it('keeps an actual guest envelope issued before backfill gradeable with identical original corrections',async()=>{
  const f=await fixture(db);const session=newAnonymousSession();
  const client=createClient(process.env.TEST_SUPABASE_URL!,process.env.TEST_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false}});
  const attempt=await startAttempt(client,{editionId:f.edition,filters:{}},session);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|content_hash|version_id|Spiegazione protetta/);
  const input={envelope:attempt.envelope,answers:attempt.questions.map(q=>({questionId:q.id,answer:q.id==='Choice'?'a':'è l’amica'}))};
  const grade=await submitAttempt(input,session);expect(grade.correct).toBe(2);
  const baseline=await captureLegacy(db);
  await copyRevision(db,f.revision,1);await finish(db,await certify(db,f.revision));
  expect(await submitAttempt(input,session)).toEqual(grade);
  expect(await captureLegacy(db)).toEqual(baseline);
});

it('executes the guarded CLI install/copy/certify/finalize and emits private reproducible reports',async()=>{
  await fixture(db);
  const [id]=execFileSync('docker',['ps','-q','--filter','publish=55422'],{encoding:'utf8'}).trim().split(/\s+/);
  const [container]=JSON.parse(execFileSync('docker',['inspect',id],{encoding:'utf8'}));
  const project=container.Config.Labels['com.supabase.cli.project'];
  const dir=mkdtempSync(join(tmpdir(),'sqs03-cli-'));
  const env={...process.env,SQS03_DATABASE_URL:process.env.TEST_DATABASE_URL};
  try {
    for(const action of ['install','backfill','certify','finalize','backfill']) {
      const file=join(dir,`${action}-${crypto.randomUUID()}.json`);
      const text=execFileSync(process.execPath,['--experimental-strip-types','scripts/question-storage/tool.ts',action,project,file],{encoding:'utf8',env});
      const report=JSON.parse(readFileSync(file,'utf8'));
      expect(statSync(file).mode&0o777).toBe(0o600);
      if(action==='install') expect(report.installed).toBe(true);
      else {
        expect(report).toMatchObject({complete:true,equivalent:true,mismatchCount:0,scope:{kind:'all'},environment:{project,database:'postgres'},preservation:{equivalent:true}});
        expect(report.preservation.beforeDigest).toBe(report.preservation.afterDigest);
        expect(text).toContain('Certificazione riuscita');
        expect(readFileSync(file+'.txt','utf8')).toBe(text);
        for(const suffix of ['.before.json','.after.json']) {
          expect(statSync(file+suffix).mode&0o777).toBe(0o600);
          expect(readFileSync(file+suffix,'utf8')).not.toContain('Spiegazione protetta');
        }
      }
      expect(text).not.toMatch(/content_hash|version_id|Spiegazione protetta/);
    }
  } finally {rmSync(dir,{recursive:true});}
},60000);
