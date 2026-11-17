import { existsSync, readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Client } from "pg";
import { expect, it } from "vitest";
import { collectionPart, openReport, resourceReader } from "../fixtures/question-storage-acceptance";
import { batch, call, certCall, connect, fixture, generation, identity, publishInput, content, certify, type Target } from "../fixtures/question-storage-publication";
import { correction, originalAttest, profiledAttest, state, preserved, forwardSnapshot } from "../fixtures/question-storage-attestation-profile";
import { focusedCertificationRegressions } from "../fixtures/question-storage-remediation";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";
import { basicQuiz } from "../fixtures/import-schema";

it.runIf(process.env.SQS08_ATTESTATION_PROFILE === "1")("profiles attestation then conditionally verifies page-local contributions", async () => {
 const output = openReport(); const { report, save } = output;
 console.log(`Private attestation report: ${output.path}`);
 let db: Client | undefined, observer: Client | undefined, timer: ReturnType<typeof setInterval> | undefined;
 let stop = "", pressure = 0, previousSwap = 0;
 const guard = () => { if (performance.now()-output.started>=600_000) stop ||= "Ten-minute profiling/measurement limit."; if(stop) throw new Error(stop); };
 const measured = async <T>(name: string, work: () => Promise<T>, detail: Record<string, unknown> = {}) => {
  guard(); const start=performance.now();
  try { const r=await work(); const ms=performance.now()-start; report.operations.push({name,...detail,ms});save();if(ms>=60_000)stop||="Statement budget exceeded.";guard();return r; }
  catch(e){report.operations.push({name,...detail,ms:performance.now()-start,code:(e as {code?:string}).code??"assertion"});save();throw e;}
 };
 const install = async (sql: string) => { await db!.query("begin");try{await db!.query(sql);await db!.query("commit");}catch(e){await db!.query("rollback");throw e;} };
 const reset = async(f: Target) => {
  const title=(await db!.query("select title from public.edition_revisions where id=$1",[f.revisionId])).rows[0].title;
  await db!.query("update public.edition_revisions set title=$2 where id=$1",[f.revisionId,`${title} verifica`]);
  await db!.query("update public.edition_revisions set title=$2 where id=$1",[f.revisionId,title]);
  f.generation=Number(await generation(db!,f.revisionId));
 };
 const statistics = async() => {
  await db!.query("select pg_stat_force_next_flush()");await observer!.query("select pg_stat_clear_snapshot()");
  return (await observer!.query("select p.proname,s.calls,s.total_time,s.self_time from pg_stat_user_functions s join pg_proc p on p.oid=s.funcid where p.pronamespace='private'::regnamespace order by p.proname")).rows;
 };
 async function profile(f:Target,proof:object,label:string){
  const sql=profiledAttest(label==="baseline"?originalAttest:readFileSync(correction,"utf8").match(/create or replace function private\.qs_cert_attest[\s\S]*?end \$\$;/)![0]);
  await install(sql.sql);
  for(const role of ["anon","authenticated","service_role"]) expect((await db!.query("select has_function_privilege($1,'private.qs_attest_profile(jsonb)','execute') allowed",[role])).rows[0].allowed).toBe(false);
  await db!.query("set track_functions='all'");const before=await statistics();const snap=await state(db!,f.revisionId);
  await db!.query("begin");const start=performance.now();
  const result=(await db!.query("select private.qs_attest_profile($1) result",[JSON.stringify(proof)])).rows[0].result;
  const ms=performance.now()-start;const profiled=await state(db!,f.revisionId);await db!.query("rollback");
  const after=await statistics();await db!.query("set track_functions='none'");
  const stages=result.profile;expect(stages).toBeTruthy();delete result.profile;
  await db!.query("begin");const normalStart=performance.now();const normal=await certCall(db!,"attest",proof);const normalMs=performance.now()-normalStart;
  expect(normal).toEqual(result);expect(await state(db!,f.revisionId)).toEqual(profiled);await db!.query("rollback");expect(await state(db!,f.revisionId)).toEqual(snap);
  const delta=after.map(row=>{const old=before.find(x=>x.proname===row.proname);return {name:row.proname,calls:Number(row.calls)-Number(old?.calls??0),totalMs:row.total_time-(old?.total_time??0),selfMs:row.self_time-(old?.self_time??0)};});
  report.operations.push({name:"stage-profile",label,sourceHash:sql.sha256,stages,ms,normalMs,statistics:delta});save();
  console.log(`Attestation ${label} stage profile: ${JSON.stringify({stages,ms,normalMs,guards:delta.filter(x=>x.name==="qs_derived_guard")})}`);
  await db!.query("drop function private.qs_attest_profile(jsonb)");
 }
 async function traversal(f:Target,label:string,count:number,limit=500,probe=false){
  const pages:CertificationPage[]=[];const ids:string[]=[];let excluded=0;const start=performance.now();
  await measured("begin",()=>certCall(db!,"begin",{revisionId:f.revisionId,generation:f.generation,activeRevisionId:f.activeRevisionId}),{label,count});
  for(let n=0;n<200;n++){
   const request={revisionId:f.revisionId,generation:f.generation,limit};
   const page=await measured("page",()=>certCall(db!,"page",request),{label,count}) as CertificationPage;
   if(page.status!=="running"){expect(page.status).toBe("complete");break;}
   pages.push(page);const zod=performance.now();const errors=validateCertificationPage(page);report.operations.push({name:"zod",label,count,phase:page.phase,ms:performance.now()-zod});expect(errors).toHaveLength(0);
   const proof={...request,step:page.step,pageHash:page.pageHash,errors};
   if(page.phase==="questions"){
    ids.push(...page.items!.map(i=>(i.document as {id:string}).id));
    if(probe&&(count<500||ids.length===1000)){const p=performance.now();await profile(f,proof,label);excluded+=performance.now()-p;}
   }
   await measured("attest",()=>certCall(db!,"attest",proof),{label,count,phase:page.phase,units:page.items?.length});
  }
  expect(ids).toHaveLength(count);expect(new Set(ids).size).toBe(count);
  expect(ids).toEqual((await db!.query("select question_id from private.revision_question_memberships where revision_id=$1 order by position",[f.revisionId])).rows.map(r=>r.question_id));
  const snapshot=await state(db!,f.revisionId);expect(snapshot.validation.status).toBe("complete");
  report.operations.push({name:"complete",label,count,limit,ms:performance.now()-start-excluded,excludedProbeMs:excluded});save();return {pages,snapshot};
 }
 try{
  db=await connect();observer=await connect();await identity(db);await db.query("set statement_timeout='60s'");await db.query("set lock_timeout='5s'");
  const read=resourceReader(),initial=read();previousSwap=initial.swapIn+initial.swapOut;
  const sample=()=>{const r=read();expect(Object.values(r).every(Number.isFinite)).toBe(true);report.resources.push({elapsedMs:performance.now()-output.started,...r});
   const swap=r.swapIn+r.swapOut;pressure=swap>previousSwap||r.psi10>=10?pressure+1:0;previousSwap=swap;
   if(r.availableKiB<2*1024**2||r.oom>initial.oom||pressure>=3||r.diskUsedPercent>70||r.diskFreeKiB<5*1024**2||initial.diskFreeKiB-r.diskFreeKiB>5*1024**2||initial.availableKiB-r.availableKiB>4*1024**2)stop||="Resource limit.";
   save();guard();return r;};expect(sample().availableKiB).toBeGreaterThanOrEqual(5*1024**2);
  const pid=(await db.query("select pg_backend_pid() pid")).rows[0].pid;
  timer=setInterval(()=>{try{sample();}catch{stop||="Monitor stopped.";}if(stop)void observer!.query("select pg_cancel_backend($1)",[pid]).catch(()=>{});},5000);
  const history=await preserved(db);const lsn=(await db.query("select pg_current_wal_lsn() lsn")).rows[0].lsn;
  if(process.env.SQS08_ATTESTATION_FORWARD_ONLY==="1"){
   const published=await fixture(db);expect(await certify(db,published)).toBe("complete");await certCall(db,"publish",publishInput(published));const frozen=await content(db,published.revisionId);
   await install(originalAttest.replace("create function","create or replace function"));const before=await forwardSnapshot(db);await install(readFileSync(correction,"utf8"));expect(await forwardSnapshot(db)).toEqual(before);
   await expect(db.query("update private.revision_inventory set question_count=question_count+1 where revision_id=$1",[published.revisionId])).rejects.toMatchObject({code:"23514"});expect(await content(db,published.revisionId)).toEqual(frozen);expect(await preserved(db)).toEqual(history);
   report.checks.push("Populated forward replacement with published native and legacy snapshots, sealed certificate/receipt/inventory/history/FKs and all unrelated catalogs/data exact; sealed inventory update denied.");
   report.operations.push({name:"storage-small-forward-only",...(await db.query("select pg_database_size(current_database()) database_bytes,pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::text wal_bytes,(select sum(pg_total_relation_size(oid))::text from pg_class where relnamespace='private'::regnamespace and relkind='r') private_bytes",[lsn])).rows[0]});
   report.state="focused-forward-complete";report.stop="Only remaining populated-native-forward/seal gap; no timings or prior regressions repeated.";sample();save();return;
  }
  if(process.env.SQS08_ATTESTATION_REGRESSIONS_ONLY==="1"){
   const {attestationRegressions}=await import("../fixtures/question-storage-attestation-regressions");await attestationRegressions(db,output);
   expect(await preserved(db)).toEqual(history);report.state="focused-regressions-complete";report.stop="Retained previous 2,048 timings/equivalence; no benchmark repeated.";sample();save();return;
  }
  // On a fresh replay the reviewed candidate is already installed. First rerun
  // the exact previously failing grouping path on a two-question fixture, then
  // restore only attestation for a controlled same-stack differential comparison.
  if(existsSync(correction)){
   const smoke=await fixture(db);await measured("candidate-sql-smoke",()=>import("../fixtures/question-storage-publication").then(m=>m.certify(db!,smoke)));
   expect((await state(db,smoke.revisionId)).validation.status).toBe("complete");
   await install(originalAttest.replace("create function","create or replace function"));
  }
  expect((await db.query("select prosrc from pg_proc where oid='private.qs_cert_attest(jsonb)'::regprocedure")).rows[0].prosrc).toBe(originalAttest.split("as $$")[1].split("$$;")[0]);
  const generic=basicQuiz();generic.questions[0].metadata!.subtopic="forme";generic.filters=[{key:"subtopic",label:"Sottoargomento",values:["forme"]}];
  const small=await fixture(db,generic);const smallOld=await traversal(small,"baseline",2,500,true);
  const f=await fixture(db,collectionPart(0,1),"conjugation");
  const added=collectionPart(1,32);f.generation=(await measured("import",()=>call(db!,"apply",batch(f,added.questions,{filters:added.filters})))).generation;
  const old=await traversal(f,"baseline",2048,500,true);
  expect(await preserved(db)).toEqual(history);
  report.state="profiled-awaiting-conditional-correction";save();console.log(`Measured baseline ready; conditional correction handoff: ${correction}`);
  // Owner has authorized only a measured conditional correction; retain the same
  // stack briefly while its evidence is reviewed and the narrow file is authored.
  const waitUntil=performance.now()+300_000;
  while(!existsSync(correction)){guard();if(performance.now()>waitUntil)throw new Error("No justified correction supplied within handoff budget.");await new Promise(r=>setTimeout(r,1000));}
  const forward=await forwardSnapshot(db);await install(readFileSync(correction,"utf8"));expect(await forwardSnapshot(db)).toEqual(forward);report.checks.push("Populated forward data/catalog/ACL/RLS/trigger/constraint/function-attribute preservation exact.");save();
  await reset(small);const smallNew=await traversal(small,"candidate",2,500,true);expect(smallNew).toEqual(smallOld);
  await reset(f);const optimized=await traversal(f,"candidate",2048,500,true);expect(optimized).toEqual(old);
  // Independent metadata inventory oracle; SQL is not its own counter oracle.
  const data=collectionPart(0,32),counts=new Map<string,number>();
  for(const q of data.questions){for(const [k,v] of Object.entries(q.metadata!))counts.set(`${k}:${v}`,(counts.get(`${k}:${v}`)??0)+1);if(!q.metadata!.subtopic)counts.set("subtopic:__unassigned",(counts.get("subtopic:__unassigned")??0)+1);}
  expect(new Map(optimized.snapshot.inventory.map((i:{dimension:string;value:string;question_count:number})=>[`${i.dimension}:${i.value}`,Number(i.question_count)]))).toEqual(counts);
  await focusedCertificationRegressions(output);guard();
  // Additional page-specific rollback/replay/concurrency/security assertions are
  // in this fixed helper, never a generic command hook or a second stack.
  const { attestationRegressions }=await import("../fixtures/question-storage-attestation-regressions");
  await attestationRegressions(db,output);
  await certCall(db,"publish",publishInput(f));expect(await preserved(db)).toEqual(history);
  const before=await state(db,f.revisionId);await expect(db.query("update private.revision_inventory set question_count=question_count+1 where revision_id=$1",[f.revisionId])).rejects.toMatchObject({code:"23514"});expect(await state(db,f.revisionId)).toEqual(before);
  report.operations.push({name:"storage",...(await db.query("select pg_database_size(current_database()) database_bytes,pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::text wal_bytes,(select sum(pg_total_relation_size(oid))::text from pg_class where relnamespace='private'::regnamespace and relkind='r') private_bytes",[lsn])).rows[0]});
  report.state="small-correction-complete-capacity-unexecuted";report.stop="No 10k/64k/twenty-revision approval; assess phase projection and stop for owner review.";sample();save();
 }catch(e){report.state="blocked";report.stop=stop||`Failure (${(e as {code?:string}).code??"assertion"}); inspect private diagnostics.`;save();throw e;}
 finally{if(timer)clearInterval(timer);try{await db?.query("rollback");}catch{}await db?.query("drop function if exists private.qs_attest_profile(jsonb)").catch(()=>{});await db?.end();await observer?.end();save();}
},600_000);
