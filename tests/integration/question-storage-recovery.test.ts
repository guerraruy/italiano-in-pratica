import { afterAll,beforeAll,it,expect } from 'vitest';
import type { Client } from 'pg';
import { setup,fixture,original,copyRevision,certify,finish } from '../fixtures/question-storage-backfill';
import { copyBatch } from '../../scripts/question-storage/tool';
import { connect,denied } from '../fixtures/question-storage';
let db:Client;
beforeAll(async()=>{db=await setup();});afterAll(async()=>{await db?.end();});
async function digest(id:string) {return (await db.query('select private.qs_bf_digest($1) d',[id])).rows[0].d as Buffer;}
it('rolls back an interrupted batch, resumes in a new connection and handles lost acknowledgment/double execution',async()=>{
  const f=await fixture(db);const before=await original(db);const d=await digest(f.revision);
  const child=await connect();await child.query('begin');await copyBatch(child,f.revision,d,1);
  // Disconnect with an uncommitted transaction: server must roll back version/key/member/checkpoint.
  await child.end();
  expect((await db.query('select * from private.revision_storage where revision_id=$1',[f.revision])).rows).toEqual([]);
  const a=await copyBatch(db,f.revision,d,1);expect(a.complete).toBe(false);
  const second=await connect();try {await copyRevision(second,f.revision,1);} finally {await second.end();}
  const report=await certify(db,f.revision);expect(report.equivalent).toBe(true);await finish(db,report);
  for(let i=0;i<2;i++) expect((await copyBatch(db,f.revision,d,1)).processed).toBe(0);
  expect(await original(db)).toEqual(before);
});
it('rolls back injected failure after version/key/member writes and rejects changed intent/source',async()=>{
  const f=await fixture(db,false),d=await digest(f.revision);
  await db.query('begin');await copyBatch(db,f.revision,d,1);
  await denied(db,"select 1/0",[],'22012');await db.query('rollback');
  expect((await db.query('select count(*)::int n from private.question_versions where edition_id=$1',[f.edition])).rows[0].n).toBe(0);
  await copyBatch(db,f.revision,d,1);
  await db.query("update public.revision_answer_keys set explanation='Nuova spiegazione' where revision_id=$1",[f.revision]);
  await expect(copyBatch(db,f.revision,d,1)).rejects.toMatchObject({code:'40001'});
  await expect(copyBatch(db,f.revision,await digest(f.revision),1)).rejects.toMatchObject({code:'23514'});
  expect((await certify(db,f.revision)).equivalent).toBe(false);
});
it('bounds batches and rejects invalid limits, stale finalization, inconsistent membership and immutable key writes',async()=>{
  const f=await fixture(db,false),d=await digest(f.revision);
  await expect(copyBatch(db,f.revision,d,501)).rejects.toMatchObject({code:'22023'});
  expect((await copyBatch(db,f.revision,d,1)).processed).toBe(1);
  await copyRevision(db,f.revision,1);const report=await certify(db,f.revision);
  await db.query("update private.revision_question_memberships set position=12 where revision_id=$1 and question_id='Text'",[f.revision]);
  await expect(finish(db,report)).rejects.toMatchObject({code:'40001'});
  await expect(copyBatch(db,f.revision,d)).rejects.toMatchObject({code:'23514'});
  await db.query('begin');
  try {await denied(db,'update private.question_version_keys set accepted_answers=accepted_answers where edition_id=$1',[f.edition]);}
  finally {await db.query('rollback');}
});
it('serializes competing operators and fails bounded lock waits',async()=>{
  const f=await fixture(db),d=await digest(f.revision);const other=await connect();
  try {
    await db.query('begin');await copyBatch(db,f.revision,d,1);
    // The 5s helper deadline is intentional, not an unbounded wait.
    await expect(copyBatch(other,f.revision,d,1)).rejects.toMatchObject({code:'55P03'});
    await db.query('commit');await copyRevision(other,f.revision,1);
    expect((await certify(other,f.revision)).equivalent).toBe(true);
  } finally {await db.query('rollback');await other.end();}
},15000);
it('detects an actual hash lookup collision during backfill and preserves the conflicting protected version',async()=>{
  const f=await fixture(db,false);
  await db.query('begin');
  try {
    const id=(await db.query("select private.qs_put_question($1,private.qs_bf_document($2,'Text') || '{\"acceptedAnswers\":[\"conflitto protetto\"]}'::jsonb) id",[f.edition,f.revision])).rows[0].id;
    const hash=(await db.query("select encode(content_hash,'hex') h from private.question_versions where version_id=$1",[id])).rows[0].h;
    // Same owner-only rolled-back hash fault injection used by S-QS-02; no guard/constraint is disabled.
    await db.query(`create or replace function private.qs_hash(value text) returns bytea language sql immutable strict set search_path='' as 'select decode(''${hash}'',''hex'')'`);
    await denied(db,'select private.qs_bf_batch($1,private.qs_bf_digest($1),1)',[f.revision]);
    expect((await db.query('select count(*)::int n from private.question_versions where edition_id=$1',[f.edition])).rows[0].n).toBe(1);
    expect((await db.query('select * from private.revision_storage where revision_id=$1',[f.revision])).rows).toEqual([]);
  } finally {await db.query('rollback');}
  await copyRevision(db,f.revision);expect((await certify(db,f.revision)).equivalent).toBe(true);
});
it('honors byte bounds, the single historical item exception and explicit oversize rejection',async()=>{
  const f=await fixture(db,false);
  await db.query("update public.revision_questions set prompt=$2 where revision_id=$1 and question_id='Text'",[f.revision,'à'.repeat(300000)]);
  const d=await digest(f.revision);
  expect((await copyBatch(db,f.revision,d)).processed).toBe(1);
  // The large second item uses one transaction by itself, preserving every UTF-8 byte.
  expect((await copyBatch(db,f.revision,d)).processed).toBe(1);
  await copyRevision(db,f.revision);expect((await certify(db,f.revision)).equivalent).toBe(true);
  const huge=await fixture(db,false);
  await db.query("update public.revision_questions set prompt=$2 where revision_id=$1 and question_id='Text'",[huge.revision,'à'.repeat(1050000)]);
  await expect(copyBatch(db,huge.revision,await digest(huge.revision))).rejects.toMatchObject({code:'54000'});
  expect((await db.query('select * from private.revision_storage where revision_id=$1',[huge.revision])).rows).toEqual([]);
},30000);

it('replays the exact committed page generation without progressing or duplicating it',async()=>{
  const f=await fixture(db);const d=await digest(f.revision);
  await db.query('select private.qs_bf_page($1,$2,0,1)',[f.revision,d]);
  const before=(await db.query('select * from private.revision_storage where revision_id=$1',[f.revision])).rows;
  expect((await db.query('select private.qs_bf_page($1,$2,0,1) result',[f.revision,d])).rows[0].result)
    .toMatchObject({processed:0,replayed:true,complete:false});
  expect((await db.query('select * from private.revision_storage where revision_id=$1',[f.revision])).rows).toEqual(before);
  await copyRevision(db,f.revision,1);expect((await certify(db,f.revision)).equivalent).toBe(true);
});
