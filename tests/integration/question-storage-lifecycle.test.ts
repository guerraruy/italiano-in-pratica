import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, afterEach, expect, it } from "vitest";
import { connect, identity, published, fixture, impact, remove, management, manage, copy, allocate, finishCopy, content, certify, certCall, publishInput, call, batch, generation } from "../fixtures/question-storage-lifecycle";
import { question } from "../fixtures/question-storage-imports";
let db: Client;
beforeAll(async()=>{db=await connect();await identity(db);});
afterAll(async()=>{await db?.end();});
beforeEach(async()=>{await db.query('begin');});
afterEach(async()=>{await db.query('rollback');});
async function fails(sql: string, values: unknown[], code: string) {
 await db.query('savepoint expected_error');
 try { await expect(db.query(sql,values)).rejects.toMatchObject({code}); }
 finally {await db.query('rollback to savepoint expected_error');await db.query('release savepoint expected_error');}
}
it('counts logical questions and retained physical versions separately without exposing protected content',async()=>{
 const f=await fixture(db); const rows=(await content(db,f.revisionId)).filter(r=>r.document.type==='text-input');
 await call(db,'apply',batch(f,[{id:rows[0].question_id,expectedVersion:rows[0].version_id,question:{...rows[0].document,acceptedAnswers:['correzione sintetica']}}],{action:'edit'}));
 const p=await impact(db,f.groupId);
 expect(p).toMatchObject({revisionCount:1,questionRecords:2,currentQuestions:2,physicalVersions:3,physicalKeys:3,attemptCount:0,answerCount:0,activeCopies:0});
 expect(JSON.stringify(p)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|correzione sintetica/);
 expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThan(131072);
});
it('fingerprints copy checkpoints and rejects an old impact even when group timestamp is unchanged',async()=>{
 const f=await published(db);const c=await copy(db,f);const first=await impact(db,f.groupId);
 await call(db,'copy',{revisionId:c.result.revisionId,step:0,limit:1});
 expect((await impact(db,f.groupId)).fingerprint).not.toBe(first.fingerprint);
 await fails('select private.qs_delete_group($1,$2,\'ELIMINA\')',[f.groupId,first.fingerprint],'P0002');
});
it('blocks deletion and visibility while an external copy is active, then detaches the completed uncertified copy',async()=>{
 const f=await published(db), c=await copy(db,f);
 expect((await impact(db,f.groupId)).activeCopies).toBe(1);
 await fails('select private.qs_delete_group($1,$2,\'ELIMINA\')',[f.groupId,(await impact(db,f.groupId)).fingerprint],'55006');
 await fails('select private.qs_manage_group($1)',[await management(db,f.groupId)],'55006');
 const dest=await finishCopy(db,c.result), original=await content(db,dest.revisionId);
 expect((await impact(db,f.groupId)).activeCopies).toBe(0);
 await remove(db,f.groupId);
 expect(await content(db,dest.revisionId)).toEqual(original);
 expect((await db.query('select j.source_revision_id job,s.source_revision_id registry,j.source_digest from private.draft_copy_jobs j join private.revision_storage s using(revision_id) where j.revision_id=$1',[dest.revisionId])).rows[0]).toMatchObject({job:null,registry:null,source_digest:expect.any(Buffer)});
 expect(await certify(db,dest)).toBe('complete');await certCall(db,'publish',publishInput(dest));
 expect(await allocate(db,c.input)).toMatchObject({revisionId:dest.revisionId,replayed:true,state:'complete'});
 expect((await db.query('select private.qs_allocation_status($1) result',[{groupId:f.groupId,operationId:c.input.operationId}])).rows[0].result).toMatchObject({revisionId:dest.revisionId,state:'complete'});
});
it('keeps certified and published independent copies exact after deleting their source',async()=>{
 const f=await published(db),c=await copy(db,f),dest=await finishCopy(db,c.result);expect(await certify(db,dest)).toBe('complete');await certCall(db,'publish',publishInput(dest));
 const contentBefore=await content(db,dest.revisionId);const certBefore=(await db.query('select to_jsonb(v) row from private.revision_validation v where revision_id=$1',[dest.revisionId])).rows;
 await remove(db,f.groupId);
 expect(await content(db,dest.revisionId)).toEqual(contentBefore);expect((await db.query('select to_jsonb(v) row from private.revision_validation v where revision_id=$1',[dest.revisionId])).rows).toEqual(certBefore);
 expect((await db.query('select public.get_attempt_grading_items($1,$2,$3) result',[dest.groupId,dest.revisionId,contentBefore.map(r=>r.question_id)])).rows[0].result).toBeTruthy();
});
it('allocates exactly one independent group on replay and rejects changed allocation intent',async()=>{
 const f=await published(db), c=await copy(db,f);
 expect(await allocate(db,c.input)).toMatchObject({...c.result,replayed:true});
 expect((await db.query('select private.qs_allocation_status($1) result',[{groupId:f.groupId,operationId:c.input.operationId}])).rows[0].result).toMatchObject({groupId:c.result.groupId,revisionId:c.result.revisionId,replayed:true});
 await fails('select private.qs_allocate_group($1)',[{...c.input,title:'Altro titolo'}],'40001');
 await fails('select private.qs_allocate_group($1)',[{...c.input,operationId:randomUUID()}],'23505');
 expect((await db.query('select title from public.edition_revisions where id=$1',[c.result.revisionId])).rows[0].title).toBe('Copia indipendente');
});
it('copies both formats and ordered alternatives with independent destination-owned versions',async()=>{
 const f=await published(db),c=await copy(db,f),dest=await finishCopy(db,c.result);const a=await content(db,f.revisionId),b=await content(db,dest.revisionId);
 expect(b.map(r=>r.document)).toEqual(a.map(r=>r.document));expect(b.map(r=>r.position)).toEqual(a.map(r=>r.position));
 expect(b.every(r=>!a.some(s=>s.version_id===r.version_id))).toBe(true);
});
for(const state of ['draft','certified','published','failed','partial-copy']) it(`cleans ${state} companions atomically with no owned orphans`,async()=>{
 const f=state==='published'||state==='partial-copy'?await published(db):await fixture(db);
 if(state==='certified')expect(await certify(db,f)).toBe('complete');
 if(state==='failed'){await db.query("update public.edition_revisions set settings=jsonb_set(settings,'{shuffleQuestions}','false') where id=$1",[f.revisionId]);f.generation=Number(await generation(db,f.revisionId));expect(await certify(db,f)).toBe('failed');}
 let target=f.groupId;
 if(state==='partial-copy'){const c=await copy(db,f);await call(db,'copy',{revisionId:c.result.revisionId,step:0,limit:1});target=c.result.groupId;}
 expect(await remove(db,target)).toBe(target);
 for(const table of ['revision_storage','question_versions','question_version_keys','draft_copy_jobs','import_batches'])expect((await db.query(`select count(*)::int n from private.${table} where edition_id=$1`,[target])).rows[0].n).toBe(0);
 expect((await db.query('select count(*)::int n from private.lifecycle_intents')).rows[0].n).toBe(0);
});
for(const phase of ['private.import_batches','private.question_version_keys','public.quiz_editions']) it(`rolls back complete deletion when ${phase} fails`,async()=>{
 const f=await published(db),before=await impact(db,f.groupId);
 await db.query("create function public.qs08a_test_fault() returns trigger language plpgsql as $$ begin raise exception 'synthetic fault' using errcode='P0001'; end $$");
 await db.query(`create trigger qs08a_test_fault before delete on ${phase} for each row execute function public.qs08a_test_fault()`);
 await fails('select private.qs_delete_group($1,$2,\'ELIMINA\')',[f.groupId,before.fingerprint],'P0001');
 expect(await impact(db,f.groupId)).toEqual(before);expect((await db.query('select count(*)::int n from private.lifecycle_intents')).rows[0].n).toBe(0);
});
for(const op of ['unpublish','archive']) it(`preserves immutable content and grading after ${op} while invalidating a correction draft`,async()=>{
 const f=await published(db),original=await content(db,f.revisionId);
 const fork=await call(db,'begin',{groupId:f.groupId,sourceId:f.revisionId,activeRevisionId:f.revisionId,operationId:randomUUID()});const dest=await finishCopy(db,{...fork,groupId:f.groupId});dest.activeRevisionId=f.revisionId;expect(await certify(db,dest)).toBe('complete');
 const input=await management(db,f.groupId,op);await manage(db,input);
 expect((await db.query('select visibility,active_revision_id from public.quiz_editions where id=$1',[f.groupId])).rows[0]).toEqual({visibility:op==='archive'?'archived':'unpublished',active_revision_id:f.revisionId});
 expect(await content(db,f.revisionId)).toEqual(original);
 expect((await db.query('select state from private.revision_storage where revision_id=$1',[dest.revisionId])).rows[0].state).toBe('copying');
 expect((await db.query('select public.get_attempt_grading_items($1,$2,$3) result',[f.groupId,f.revisionId,original.map(r=>r.question_id)])).rows[0].result).toBeTruthy();
 await fails('select private.qs_manage_group($1)',[input],'40001');
 await db.query('savepoint public_read');await db.query('set local role anon');
 expect((await db.query('select id from public.quiz_editions where id=$1',[f.groupId])).rows).toEqual([]);await db.query('rollback to savepoint public_read');
});
it('blocks mutable-source edits until its active copy completes',async()=>{
 const f=await fixture(db);const groupId=(await db.query('insert into public.quiz_editions(quiz_id,number) select quiz_id,2 from public.quiz_editions where id=$1 returning id',[f.groupId])).rows[0].id;
 await call(db,'begin',{groupId,sourceId:f.revisionId,activeRevisionId:null,operationId:randomUUID()});
 await fails('update public.edition_revisions set title=\'Origine modificata\' where id=$1',[f.revisionId],'55006');
 await fails('select private.qs_import_apply($1)',[batch(f,[question('another')])],'55006');
});
