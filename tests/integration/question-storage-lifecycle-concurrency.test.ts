import type { Client } from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { connect, identity, published, fixture, management, manage, copy, allocate, finishCopy, remove, impact, call, certify, certCall, publishInput } from "../fixtures/question-storage-lifecycle";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { randomUUID } from "node:crypto";
let db: Client, other: Client;
beforeAll(async()=>{db=await connect();other=await connect();await identity(db);await identity(other);await db.query("set statement_timeout='60s'");await other.query("set statement_timeout='60s';set lock_timeout='5s'");});
afterAll(async()=>{await db?.end();await other?.end();});
async function blocked(){const pid=(await other.query('select pg_backend_pid() pid')).rows[0].pid;return pid;}
async function waitForLock(pid:number){
 for(let n=0;n<100;n++){const r=await db.query('select cardinality(pg_blocking_pids($1))>0 waiting',[pid]);if(r.rows[0].waiting)return;await new Promise(r=>setTimeout(r,20));}
 throw Error('Expected real database lock contention');
}
const outcome=<T>(p:Promise<T>)=>p.then(value=>({value,error:null}),error=>({value:null,error}));
it('serializes copy progress against deletion and rejects its now-stale fingerprint',async()=>{
 const f=await published(db),c=await copy(db,f),preview=await impact(db,f.groupId),pid=await blocked();
 try{
  await db.query('begin');await call(db,'copy',{revisionId:c.result.revisionId,step:0,limit:1});
  const pending=outcome(remove(other,f.groupId,preview.fingerprint));await waitForLock(pid);
  await finishCopy(db,c.result);await db.query('commit');expect((await pending).error).toMatchObject({code:'P0002'});
  await remove(db,f.groupId);expect((await impact(db,c.result.groupId)).currentQuestions).toBe(2);
 }finally{await db.query('rollback');await remove(db,c.result.groupId);if((await db.query('select id from public.quiz_editions where id=$1',[f.groupId])).rowCount)await remove(db,f.groupId);}
},15000);
it('locks copy creation against a mutable source edit and preserves the source after the copy commits',async()=>{
 const f=await fixture(db),target=(await db.query('insert into public.quiz_editions(quiz_id,number) select quiz_id,2 from public.quiz_editions where id=$1 returning id',[f.groupId])).rows[0].id,pid=await blocked();
 try{
  await db.query('begin');await call(db,'begin',{groupId:target,sourceId:f.revisionId,activeRevisionId:null,operationId:randomUUID()});
  const pending=outcome(other.query("update public.edition_revisions set title='Modifica concorrente' where id=$1",[f.revisionId]));await waitForLock(pid);await db.query('commit');expect((await pending).error).toMatchObject({code:'55006'});
 }finally{await db.query('rollback');await remove(db,target);await remove(db,f.groupId);}
},15000);
it('serializes publication and withdrawal without changing the former immutable snapshot',async()=>{
 const f=await published(db),fork=await call(db,'begin',{groupId:f.groupId,sourceId:f.revisionId,activeRevisionId:f.revisionId,operationId:randomUUID()});const next=await finishCopy(db,{...fork,groupId:f.groupId});next.activeRevisionId=f.revisionId;expect(await certify(db,next)).toBe('complete');
 const input=await management(db,f.groupId),pid=await blocked();
 try{
  await db.query('begin');await certCall(db,'publish',publishInput(next));const pending=outcome(manage(other,input));await waitForLock(pid);await db.query('commit');expect((await pending).error).toMatchObject({code:'40001'});
  expect((await db.query('select status from public.edition_revisions where id=$1',[f.revisionId])).rows[0].status).toBe('published');
 }finally{await db.query('rollback');await remove(db,f.groupId);}
},15000);
it('rechecks live administrator eligibility after waiting for the group lock',async()=>{
 const auth=await openAdminAuthFixture(),actor=await auth.identity(),f=await published(db),input=await management(db,f.groupId),pid=await blocked();
 try{
  await identity(other,actor.id);await db.query('begin');await db.query('select private.qs_lock_group($1)',[f.groupId]);const pending=outcome(manage(other,input));await waitForLock(pid);
  await auth.db.query("update public.profiles set approval_status='suspended' where id=$1",[actor.id]);await db.query('commit');expect((await pending).error).toMatchObject({code:'42501'});
 }finally{await db.query('rollback');await identity(other);await remove(db,f.groupId);await auth.close();}
},15000);
it('replays a competing identical allocation after the first transaction commits',async()=>{
 const f=await published(db),input={...await management(db,f.groupId),operation:undefined,operationId:randomUUID(),number:2,title:'Copia concorrente'},pid=await blocked();let destination:string|undefined;
 try{
  await db.query('begin');const first=await allocate(db,input);destination=first.groupId;const pending=outcome(allocate(other,input));await waitForLock(pid);await db.query('commit');expect((await pending).value).toMatchObject({groupId:destination,revisionId:first.revisionId,replayed:true});
 }finally{await db.query('rollback');if(destination)await remove(db,destination);await remove(db,f.groupId);}
},15000);
