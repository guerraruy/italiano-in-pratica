import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { canonical, hash } from "../../scripts/question-storage/tool";
import { basicQuiz } from "./import-schema";
import { originalAttest, correction } from "./question-storage-attestation-profile";
import type { Client } from "pg";
import { expect } from "vitest";
import { fixture, certCall, identity, connect, batch, call, generation, certify, publishInput, content } from "./question-storage-publication";
import { state } from "./question-storage-attestation-profile";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";
import { openAdminAuthFixture } from "./admin-auth";
import type { openReport } from "./question-storage-acceptance";

async function questionProof(db:Client,f:Awaited<ReturnType<typeof fixture>>,limit=1){
 await certCall(db,"begin",{revisionId:f.revisionId,generation:f.generation,activeRevisionId:f.activeRevisionId});
 for(let i=0;i<20;i++){
  const page=await certCall(db,"page",{revisionId:f.revisionId,generation:f.generation,limit}) as CertificationPage;
  const proof={revisionId:f.revisionId,generation:f.generation,step:page.step,limit,pageHash:page.pageHash,errors:validateCertificationPage(page)};
  if(page.phase==="questions")return proof;
  await certCall(db,"attest",proof);
 }
 throw new Error("Missing question checkpoint.");
}
async function blocked(observer:Client,pid:number){
 for(let n=0;n<100;n++){
  if((await observer.query("select cardinality(pg_blocking_pids($1))>0 blocked",[pid])).rows[0].blocked)return;
  await new Promise(r=>setTimeout(r,10));
 }
 throw new Error("Expected a real blocked session.");
}

export async function attestationRegressions(db:Client,output:ReturnType<typeof openReport>){
 const check=(text:string)=>{output.report.checks.push(text);output.save();};
 // Small differential page sizes and an independent JS canonical/digest fold.
 const data=basicQuiz();data.questions[0].metadata!.subtopic="forme";
 data.questions.push({...data.questions[1],id:"terza-domanda"});
 data.filters=[{key:"category",label:"Categoria",values:["articoli"]},{key:"subtopic",label:"Sottoargomento",values:["forme"]}];
 const differential=await fixture(db,data);let expected:Awaited<ReturnType<typeof state>>|undefined;
 const apply=async(sql:string)=>{await db.query("begin");try{await db.query(sql);await db.query("commit");}catch(e){await db.query("rollback");throw e;}};
 for(const [label,limit] of [["baseline",1],["candidate",2],["candidate",500]] as const){
  await apply(label==="baseline"?originalAttest.replace("create function","create or replace function"):readFileSync(correction,"utf8"));
  if(expected){const title=(await db.query("select title from public.edition_revisions where id=$1",[differential.revisionId])).rows[0].title;await db.query("update public.edition_revisions set title=$2 where id=$1",[differential.revisionId,title+" verifica"]);await db.query("update public.edition_revisions set title=$2 where id=$1",[differential.revisionId,title]);differential.generation=Number(await generation(db,differential.revisionId));}
  await certCall(db,"begin",{revisionId:differential.revisionId,generation:differential.generation,activeRevisionId:null});let digest=createHash("sha256").update("question-storage-v1").digest();let seen=0;
  for(let step=0;step<100;step++){
   const page=await certCall(db,"page",{revisionId:differential.revisionId,generation:differential.generation,limit}) as CertificationPage;
   if(page.status!=="running"){expect(page.status).toBe("complete");break;}
   for(const item of page.items!){let record:unknown=[page.phase,item];if(page.phase==="questions"){const q=data.questions[seen++];expect((item.document as {document:unknown}).document).toEqual(q);record=["questions",{position:item.key,questionId:q.id,contentHash:hash(q)}];}else if(page.phase==="coverage")throw new Error("Independent generic fixture must have no slots.");digest=createHash("sha256").update(Buffer.concat([digest,Buffer.from(canonical(record),"utf8")])).digest();}
   await certCall(db,"attest",{revisionId:differential.revisionId,generation:differential.generation,step:page.step,limit,pageHash:page.pageHash,errors:validateCertificationPage(page)});
  }
  expect(seen).toBe(3);const current=await state(db,differential.revisionId);expect(current.summary.content_digest).toBe("\\x"+digest.toString("hex"));
  // Progress step/receipt count legitimately depend on page size; content evidence does not.
  const semantic={...current,progress:undefined,receipts:undefined};if(expected)expect(semantic).toEqual(expected);else expected=semantic;
 }
 check("Exact small both-format content/digest/inventory/count/error equivalence across old limit 1 and candidate limits 2/500; independent JS question hashing and ordered v1 digest fold.");
 const f=await fixture(db);const proof=await questionProof(db,f);const before=await state(db,f.revisionId);
 // Faults occur after real candidate contributions, checkpoint or receipt writes.
 for(const [table,timing] of [["revision_inventory","after insert"],["certification_progress","after update"],["certification_pages","after insert"]]){
  await db.query("begin");
  try{
   await db.query("create function private.qs_attest_fault() returns trigger language plpgsql as $$ begin raise exception 'Errore sintetico'; end $$");
   await db.query(`create trigger qs_attest_fault ${timing} on private.${table} for each row execute function private.qs_attest_fault()`);
   await db.query("savepoint fault");await expect(certCall(db,"attest",proof)).rejects.toMatchObject({code:"P0001"});await db.query("rollback to savepoint fault");expect(await state(db,f.revisionId)).toEqual(before);
  }finally{await db.query("rollback");}
 }
 await db.query("begin");await certCall(db,"attest",proof);await db.query("rollback");expect(await state(db,f.revisionId)).toEqual(before);
 const other=await connect(),reader=await connect();await identity(other);const pid=(await other.query("select pg_backend_pid() pid")).rows[0].pid;
 try{
  await db.query("begin");await certCall(db,"attest",proof);const committed=await state(db,f.revisionId);
  expect(await state(reader,f.revisionId)).toEqual(before);
  const replay=certCall(other,"attest",proof);await blocked(reader,pid);await db.query("commit");expect(await replay).toMatchObject({replayed:true});expect(await state(db,f.revisionId)).toEqual(committed);
  for(const altered of [{...proof,pageHash:"00".repeat(32)},{...proof,limit:2},{...proof,errors:[{path:"questions[0]",message:"Campo non valido."}]},{...proof,step:proof.step+20}])await expect(certCall(db,"attest",altered)).rejects.toMatchObject({code:"40001"});
  check("Question-page rollback at inventory/checkpoint/receipt; independent reader atomicity; interrupted resume; simultaneous exact replay and altered request rejection.");
  const next=await questionProof(db,f);
  await db.query("begin");await certCall(db,"attest",next);
  const edit=call(other,"apply",batch(f,[{id:"later-attest",type:"text-input",prompt:"Domanda sintetica",metadata:{category:"articoli"},acceptedAnswers:["lo"]}]));
  await blocked(reader,pid);
  const unrelated=await fixture(reader);expect(await certify(reader,unrelated)).toBe("complete");
  await db.query("commit");const result=await edit;f.generation=result.generation;await expect(certCall(db,"attest",next)).rejects.toMatchObject({code:"40001"});expect(await certify(db,f)).toBe("complete");
  check("Real edit waits for page then invalidates generation; stale attest rejected; unrelated group certification proceeds.");
  const timeoutFixture=await fixture(db);const timeoutProof=await questionProof(db,timeoutFixture);
  await db.query("begin");await db.query("select private.qs_lock_revision($1)",[timeoutFixture.revisionId]);
  // Function's 5s lock budget remains effective; no longer timeout is introduced.
  await expect(certCall(other,"attest",timeoutProof)).rejects.toMatchObject({code:"55P03"});await db.query("rollback");expect((await state(db,timeoutFixture.revisionId)).validation.checked_count).toBe(0);
 }finally{await db.query("rollback");await other.end();await reader.end();}
 const auth=await openAdminAuthFixture();
 try{
  const secured=await fixture(db);const signed=await questionProof(db,secured);
  for(const role of ["anon","authenticated","service_role"]){
   await db.query("begin");try{await db.query(`set local role ${role}`);await expect(certCall(db,"attest",signed)).rejects.toMatchObject({code:"42501"});}finally{await db.query("rollback");}
  }
  for(const [role,status,verified] of [["student","approved",true],["admin","pending",true],["admin","rejected",true],["admin","suspended",true],["admin","approved",false]] as const){const actor=await auth.identity(role,status,true);if(!verified)await auth.db.query("update auth.users set email_confirmed_at=null where id=$1",[actor.id]);await identity(db,actor.id);await expect(certCall(db,"attest",signed)).rejects.toMatchObject({code:"42501"});}
  await identity(db);
  const actor=await auth.identity();await identity(db,actor.id);const revocable=await fixture(db);await identity(db,actor.id);const request=await questionProof(db,revocable);
  const waiter=await connect(),locker=await connect();await identity(waiter,actor.id);await identity(locker);const waiterPid=(await waiter.query("select pg_backend_pid() pid")).rows[0].pid;
  try{await locker.query("begin");await locker.query("select private.qs_lock_revision($1)",[revocable.revisionId]);const waiting=certCall(waiter,"attest",request).catch(e=>e);await blocked(auth.db,waiterPid);await auth.db.query("update public.profiles set approval_status='suspended' where id=$1",[actor.id]);await locker.query("commit");expect(await waiting).toMatchObject({code:"42501"});expect((await state(db,revocable.revisionId)).validation.checked_count).toBe(0);}finally{await locker.query("rollback");await waiter.end();await locker.end();}
  await identity(db);check("Actual roles and account status/verification negatives; initiating-admin revocation after real lock wait; unchanged finite lock timeout.");
 }finally{await identity(db);await auth.close();}
 // Errors still count every submitted diagnostic while retaining only 1,000 examples.
 const failed=await fixture(db);let bad=await questionProof(db,failed);
 await certCall(db,"attest",{...bad,errors:Array.from({length:1000},(_,i)=>({path:`questions[${i}]`,message:"Campo non valido."}))});bad=await questionProof(db,failed);await certCall(db,"attest",{...bad,errors:[{path:"questions[1]",message:"Campo non valido."}]});expect(await certify(db,failed)).toBe("failed");
 const failure=await state(db,failed.revisionId);expect(failure.validation.error_count).toBe(1001);expect(failure.errors).toHaveLength(1000);expect(failure.validation.checked_count).toBe(2);
 await expect(certCall(db,"publish",publishInput(failed))).rejects.toMatchObject({code:"40001"});
 // A wrong supplied inventory fingerprint is rejected by the unchanged guard.
 const collision=await fixture(db);await expect(db.query("insert into private.revision_inventory values($1,'category',decode(repeat('00',32),'hex'),'articoli',$2,1)",[collision.revisionId,collision.generation])).rejects.toMatchObject({code:"23514"});
 // Separate fresh INSERT versus conflict UPDATE guard cost; rolled-back DML
 // plans on a tiny unsealed fixture, not a second certification benchmark.
 await db.query("begin");
 try{for(const kind of ["fresh-inventory-insert","existing-inventory-conflict"]){const plan=await db.query(`explain (analyze,buffers,verbose,settings,format json)
  insert into private.revision_inventory(revision_id,dimension,value_hash,value,generation,question_count)
  values($1,'category',private.qs_hash('articoli'),'articoli',$2,1)
  on conflict(revision_id,dimension,value_hash) do update set question_count=private.revision_inventory.question_count+1`,[collision.revisionId,collision.generation]);output.report.plans.push({name:kind,context:"rolled-back owned fixture, actual guards, owner/definer DML",plan:plan.rows[0]["QUERY PLAN"]});}}finally{await db.query("rollback");output.save();}
 expect((await db.query("select exists(select 1 from (values ('verb','same-hash','andare'),('verb','same-hash','essere')) c(dimension,hash,value) group by dimension collate \"C\",hash having count(distinct value collate \"C\")>1) collision")).rows[0].collision).toBe(true);
 check("Failed-run inventory/count behavior and 1,000-example/total-error cap; failed publication denied; real hash mismatch rejection and synthetic collision predicate.");
 const historical=await fixture(db);expect(await certify(db,historical)).toBe("complete");await certCall(db,"publish",publishInput(historical));const old=await content(db,historical.revisionId);
 const copy=await call(db,"begin",{groupId:historical.groupId,sourceId:historical.revisionId,activeRevisionId:historical.revisionId,operationId:crypto.randomUUID()});
 for(let step=0;step<10;step++){const r=await call(db,"copy",{revisionId:copy.revisionId,step,limit:1000});if(r.state==="complete")break;}
 const newer={...historical,revisionId:copy.revisionId,generation:Number(await generation(db,copy.revisionId)),activeRevisionId:historical.revisionId};expect(await certify(db,newer)).toBe("complete");await certCall(db,"publish",publishInput(newer));expect(await content(db,historical.revisionId)).toEqual(old);
 const keys=(await db.query("select * from public.get_attempt_grading_items($1,$2,$3)",[historical.groupId,historical.revisionId,old.map(q=>q.question_id)])).rows;expect(JSON.stringify(keys)).toContain("sono andata");
 await db.query("begin");try{await db.query("set local role anon");const safe=(await db.query("select public.qs_prepare($1) result",[historical.groupId])).rows[0].result;expect(JSON.stringify(safe)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_digest/);}finally{await db.query("rollback");}
 const status=(await db.query("select public.qs_validation_status($1) result",[{revisionId:failed.revisionId,generation:failed.generation}])).rows[0].result;expect(JSON.stringify(status)).not.toMatch(/sono andata|acceptedAnswers|correctOptionId|explanation|version_id|content_digest/);
 check("Old native published keys/content survive subsequent publication; public prepare and protected audit errors remain answer-free; no history/FK mutation.");
}
