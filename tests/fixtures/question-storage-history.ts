import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { expect } from 'vitest';
import { connect } from './question-storage';
import { fixture, copyRevision, certify, finish } from './question-storage-backfill';
export const historyMigration='20261115020000_historical_question_resolution.sql';
export async function historicalFixture(db:Client) {
  const f=await fixture(db);
  await db.query("update public.revision_answer_keys set accepted_answers=ARRAY['nuova','nuove'],explanation='Spiegazione successiva.' where revision_id=$1 and question_id='Text'",[f.draft]);
  await db.query("update public.revision_answer_keys set correct_option_id='b' where revision_id=$1 and question_id='Choice'",[f.draft]);
  await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1",[f.draft]);
  return f;
}
export async function certifyAll(db:Client) {
  for(const {id} of (await db.query('select id from public.edition_revisions order by id')).rows) await copyRevision(db,id);
  const report=await certify(db);expect(report.differences).toEqual([]);await finish(db,report);return certify(db);
}
export async function grading(db:Client,edition:string,revision:string,ids=['Text','Choice']) {
  return (await db.query('select public.get_attempt_grading_items($1,$2,$3) result',[edition,revision,ids])).rows[0].result;
}
export async function save(db:Client,edition:string,revision:string,learner:string,blank=false,id:string=randomUUID()) {
  const items=[{questionId:'Text',answer:blank?' \t\u00a0\ufeff ':'È L’AMICA',correct:!blank,optionOrder:null},
    {questionId:'Choice',answer:blank?'':'a',correct:!blank,optionOrder:['b','a']}];
  const args=[learner,id,edition,revision,{},Math.floor(Date.now()/1000)-10,2,blank?0:2,JSON.stringify(items)];
  await db.query('select public.save_graded_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9)',args);
  return {id,args,items};
}
/** Separate owned DB: populated original chain, no access to everyday platform. */
export async function forwardDatabase(owner:Client) {
  const ids=execFileSync('docker',['ps','-q','--filter','publish=55422'],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  expect(ids).toHaveLength(1);
  const [container]=JSON.parse(execFileSync('docker',['inspect',ids[0]],{encoding:'utf8'}));
  expect(container.Config.Labels['com.supabase.cli.project']).toMatch(/^iip-tests-[a-f0-9]{12}$/);
  expect(container.NetworkSettings.Ports['5432/tcp']).toEqual([{HostIp:'127.0.0.1',HostPort:'55422'}]);
  const schema=execFileSync('docker',['exec',ids[0],'pg_dump','-U','postgres','-d','postgres','--schema-only','--schema=auth','--schema=extensions','--no-owner','--no-privileges','--no-publications','--no-subscriptions'],{encoding:'utf8',maxBuffer:16*1024*1024});
  const trigger=/^CREATE TRIGGER create_student_profile[^;]+;\n/gm;expect(schema.match(trigger)).toHaveLength(1);
  const name=`iip_sqs04_${randomUUID().replaceAll('-','')}`;
  await owner.query(`create database "${name}"`);
  const url=new URL(process.env.TEST_DATABASE_URL!);url.pathname=`/${name}`;
  const db=new Client({connectionString:url.href,ssl:false});
  try {
    await db.connect();await db.query(schema.replace(trigger,'').replace(/^\\(?:un)?restrict .*\n/gm,''));
    for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')&&f<historyMigration).sort()) {
      await db.query('begin');await db.query(readFileSync(`supabase/migrations/${file}`,'utf8'));await db.query('commit');
    }
    await db.query(readFileSync('supabase/seed.sql','utf8'));
    return {db,url:url.href,async close(){await db.end();await owner.query(`drop database "${name}"`);}};
  } catch(error) {await db.end();await owner.query(`drop database "${name}"`);throw error;}
}
export {connect};
