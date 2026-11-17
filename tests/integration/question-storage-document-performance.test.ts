import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Client } from "pg";
import { expect, it } from "vitest";
import { collectionPart, openReport, resourceReader } from "../fixtures/question-storage-acceptance";
import { batch, call, certCall, connect, draft, fixture, generation, identity, publishInput, type Target } from "../fixtures/question-storage-publication";
import { focusedCertificationRegressions } from "../fixtures/question-storage-remediation";
import { basicQuiz } from "../fixtures/import-schema";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";

const migration = "supabase/migrations/20261117000000_bounded_certification_documents.sql";
const original = /create function private\.qs_cert_page\(input jsonb\)[\s\S]*?end \$\$;/.exec(readFileSync("supabase/migrations/20261116000000_generation_bound_publication.sql", "utf8"))?.[0].replace("create function", "create or replace function");
if (!original) throw new Error("Original certification function not found.");

it.runIf(process.env.SQS08_DOCUMENT_REMEDIATION === "1")("preserves exact pages and certification while bounding protected reconstruction", async () => {
 const output = openReport(); const { report, save } = output;
 console.log(`Private document remediation report: ${output.path}`);
 let db: Client | undefined, observer: Client | undefined;
 let timer: ReturnType<typeof setInterval> | undefined;
 let stopped = "", pressure = 0, previousSwap = 0;
 const guard = () => { if (performance.now() - output.started >= 600_000) stopped ||= "Ten-minute diagnostic budget reached."; if (stopped) throw new Error(stopped); };
 async function measured<T>(name: string, work: () => Promise<T>, detail: Record<string, unknown> = {}) {
  guard(); const start = performance.now();
  try {
   const result = await work(); const ms = performance.now() - start;
   report.operations.push({ name, ...detail, ms }); save();
   if (ms >= 60_000) stopped ||= "Individual statement budget reached.";
   guard(); return result;
  } catch (error) { report.operations.push({ name, ...detail, ms: performance.now() - start, errorCode: (error as { code?: string }).code ?? "assertion" }); save(); throw error; }
 }
 const install = async (sql: string) => {
  await db!.query("begin");
  try { await db!.query(sql); await db!.query("commit"); } catch (error) { await db!.query("rollback"); throw error; }
 };
 async function footprint() {
  return (await db!.query(`select
   (select md5(string_agg(pg_get_functiondef(oid),'' order by oid)) from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and prokind='f' and oid<>'private.qs_cert_page(jsonb)'::regprocedure) routines,
   (select row(proowner,proacl,prosecdef,provolatile,proisstrict,proconfig)::text from pg_proc where oid='private.qs_cert_page(jsonb)'::regprocedure) attributes,
   (select md5(string_agg(row(oid,relowner,relacl,relrowsecurity,relforcerowsecurity)::text,'' order by oid)) from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace)) relations,
   (select md5(string_agg(row(oid,pg_get_constraintdef(oid),convalidated)::text,'' order by oid)) from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace)) constraints,
   (select md5(string_agg(to_jsonb(p)::text,'' order by schemaname,tablename,policyname)) from pg_policies p where schemaname in ('public','private')) policies,
   (select md5(string_agg(to_jsonb(m)::text,'' order by revision_id,question_id)) from private.revision_question_memberships m) memberships,
   (select md5(string_agg(to_jsonb(v)::text,'' order by version_id)) from private.question_versions v) versions,
   (select md5(string_agg(to_jsonb(k)::text,'' order by version_id)) from private.question_version_keys k) keys,
   (select md5(string_agg(to_jsonb(r)::text,'' order by id)) from public.edition_revisions r) revisions,
   (select md5(string_agg(to_jsonb(v)::text,'' order by revision_id,generation)) from private.revision_validation v) validations`)).rows;
 }
 const historySql = `select
  (select md5(string_agg(to_jsonb(q)::text,'' order by revision_id,question_id)) from public.revision_questions q) questions,
  (select md5(string_agg(to_jsonb(k)::text,'' order by revision_id,question_id)) from public.revision_answer_keys k) keys,
  (select md5(string_agg(to_jsonb(a)::text,'' order by id)) from public.attempts a) attempts,
  (select md5(string_agg(to_jsonb(a)::text,'' order by attempt_id,question_id)) from public.attempt_answers a) answers,
  (select md5(string_agg(to_jsonb(p)::text,'' order by id)) from public.profiles p) profiles`;
 const reset = async (f: Target) => {
  const title = (await db!.query("select title from public.edition_revisions where id=$1", [f.revisionId])).rows[0].title;
  await db!.query("update public.edition_revisions set title=$2 where id=$1", [f.revisionId, `${title} — verifica`]);
  await db!.query("update public.edition_revisions set title=$2 where id=$1", [f.revisionId, title]);
  f.generation = Number(await generation(db!, f.revisionId));
 };
 async function snapshot(f: Target) {
  return (await db!.query(`select
   (select encode(content_digest,'hex') from private.revision_summaries where revision_id=$1) digest,
   (select jsonb_agg(to_jsonb(i)-'generation' order by dimension,value) from private.revision_inventory i where revision_id=$1) inventory,
   (select jsonb_agg(to_jsonb(s)-'generation' order by block_kind,block_key,slot_key) from private.revision_slot_counts s where revision_id=$1) slots`, [f.revisionId])).rows;
 }
 async function calls() {
  await db!.query("select pg_stat_force_next_flush()"); await observer!.query("select pg_stat_clear_snapshot()");
  return Number((await observer!.query("select coalesce((select calls from pg_stat_user_functions where funcid='private.qs_question_document(uuid)'::regprocedure),0) calls")).rows[0].calls);
 }
 async function traversal(f: Target, label: string, count: number, limit = 500, expected?: CertificationPage[], probes = false) {
  const start = performance.now(); const pages: CertificationPage[] = []; const ids: string[] = [];
  await measured("begin", () => certCall(db!, "begin", { revisionId: f.revisionId, generation: f.generation, activeRevisionId: f.activeRevisionId }), { label, count });
  let complete = false, counted = false, probeMs = 0;
  for (let i = 0; i < Math.ceil(count * 2 / limit) + 30; i++) {
   const request = { revisionId: f.revisionId, generation: f.generation, limit };
   const page = await measured("page", () => certCall(db!, "page", request), { label, count }) as CertificationPage & { exhausted?: boolean };
   if (page.status !== "running") { expect(page.status).toBe("complete"); complete = true; break; }
   pages.push(page); if (expected) expect(page).toEqual(expected[pages.length - 1]);
   if (page.phase === "questions") for (const item of page.items ?? []) ids.push((item.document as { id: string }).id);
   if (page.phase === "questions" && probes && !counted) {
    const probeStart = performance.now();
    const before = await calls();
    const again = await certCall(db!, "page", request) as CertificationPage;
    const delta = await calls() - before;
    expect(again).toEqual(page);
    if (label === "optimized") expect(delta).toBe((page.items?.length ?? 0) + (page.exhausted ? 0 : page.items!.length < limit ? 1 : 0));
    report.operations.push({ name: "document-calls", label, count, returned: page.items?.length, calls: delta, limit }); save(); counted = true;
    probeMs += performance.now() - probeStart;
   }
   const errors = validateCertificationPage(page); expect(errors).toHaveLength(0);
   await measured("attest", () => certCall(db!, "attest", { ...request, step: page.step, pageHash: page.pageHash, errors }), { label, count, phase: page.phase, units: page.items?.length });
  }
  expect(complete).toBe(true); expect(ids).toHaveLength(count); expect(new Set(ids).size).toBe(count);
  if (expected) expect(pages).toHaveLength(expected.length);
  const actualIds = (await db!.query("select question_id from private.revision_question_memberships where revision_id=$1 order by position", [f.revisionId])).rows.map(r => r.question_id);
  expect(ids).toEqual(actualIds);
  report.operations.push({ name: "complete", label, count, limit, ms: performance.now() - start - probeMs, excludedProbeMs: probeMs }); save();
  return pages;
 }
 try {
  db = await connect(); observer = await connect(); await identity(db);
  await db.query("set statement_timeout='60s'"); await db.query("set lock_timeout='5s'"); await db.query("set track_functions='all'");
  const read = resourceReader(), initial = read(); previousSwap = initial.swapIn + initial.swapOut;
  const sample = () => {
   const r = read(); if (!Object.values(r).every(Number.isFinite)) throw new Error("Incomplete resource probe.");
   report.resources.push({ elapsedMs: performance.now() - output.started, ...r });
   const swap = r.swapIn + r.swapOut; pressure = swap > previousSwap || r.psi10 >= 10 ? pressure + 1 : 0; previousSwap = swap;
   if (r.availableKiB < 2 * 1024 ** 2 || r.oom > initial.oom || pressure >= 3 || r.diskUsedPercent > 70 || r.diskFreeKiB < 5 * 1024 ** 2 || initial.diskFreeKiB-r.diskFreeKiB > 5 * 1024 ** 2 || initial.availableKiB-r.availableKiB > 4 * 1024 ** 2) stopped ||= "Resource threshold reached.";
   save(); guard(); return r;
  };
  expect(sample().availableKiB).toBeGreaterThanOrEqual(5 * 1024 ** 2);
  const pid = (await db.query("select pg_backend_pid() pid")).rows[0].pid;
  timer = setInterval(() => { try { sample(); } catch { stopped ||= "Monitoring/deadline stop."; } if (stopped) void observer!.query("select pg_cancel_backend($1)", [pid]).catch(() => {}); }, 5000);
  const history = (await db.query(historySql)).rows;
  const f: Target = { ...await draft(db, "conjugation"), activeRevisionId: null };
  let previous = 0;
  // A failing boundary fixture can be rerun without repeating completed timings.
  for (const verbs of process.env.SQS08_DOCUMENT_BOUNDARIES_ONLY === "1" ? [] : [8, 32]) {
   guard(); expect(sample().availableKiB).toBeGreaterThanOrEqual(5 * 1024 ** 2);
   if (previous) {
    const next = await call(db, "begin", { groupId: f.groupId, sourceId: f.revisionId, activeRevisionId: f.revisionId, operationId: crypto.randomUUID() });
    f.activeRevisionId = f.revisionId; f.revisionId = next.revisionId; let step = next.step, done = false;
    for (let i=0; i<8; i++) { const page = await call(db,"copy",{ revisionId:f.revisionId,step,limit:1000 }); step=page.step; if(page.state==="complete"){done=true;break;} }
    expect(done).toBe(true); f.generation=Number(await generation(db,f.revisionId));
   }
   for(let first=previous;first<verbs;first+=22){
    const raw=JSON.stringify(collectionPart(first,Math.min(first+22,verbs)));const parsed=validateIncrementalBatch(raw);
    expect(parsed.success).toBe(true);if(!parsed.success)throw new Error("Synthetic batch rejected.");
    f.generation=(await call(db,"apply",batch(f,parsed.data.questions,{filters:parsed.data.filters,activeRevisionId:f.activeRevisionId}))).generation;
   }
   const count=verbs*64;
   await install(original!);
   const oldPages=await traversal(f,"original",count,500,undefined,true);const before=await snapshot(f);
   const preserved=await footprint();await install(readFileSync(migration,"utf8"));expect(await footprint()).toEqual(preserved);
   await reset(f);
   await traversal(f,"optimized",count,500,oldPages,true);expect(await snapshot(f)).toEqual(before);
   // Different page size changes page identity, never final digest or contributions.
   if(verbs===8){await reset(f);await traversal(f,"optimized-size-127",count,127);expect(await snapshot(f)).toEqual(before);}
   for(const [label,sqlSource] of [["original",original!],["optimized",readFileSync(migration,"utf8")]]){
    const loop=/for row in\s+(with declarations as \([\s\S]*?limit cap\+1)\s+loop/.exec(sqlSource)?.[1];if(!loop)throw new Error("Page SQL missing.");
    for(const cursor of [null,Math.floor(count/2)]){
     const sql=loop.replaceAll("p.phase","'questions'").replaceAll("p.cursor","$2::jsonb").replace(/\btarget\b/g,"$1::uuid").replace(/\bcap\b/g,"$3::integer");
     const plan=await measured("plan",()=>db!.query(`explain (analyze,buffers,verbose,settings,format json) ${sql}`,[f.revisionId,cursor===null?null:JSON.stringify(cursor),500]),{label,count,cursor});
     report.plans.push({label,count,cursor,context:"exact owner/definer loop SQL; optimized reconstruction is separately counted inside PL/pgSQL",plan:plan.rows[0]["QUERY PLAN"]});save();
    }
   }
   await certCall(db,"publish",publishInput(f));expect((await db.query(historySql)).rows).toEqual(history);
   report.checks.push(`Exact ordered pages/hash/digest/inventory/slots and ${count} unique IDs; populated function-only forward and original history preserved.`);save();previous=verbs;
  }
  // Small mixed-format, gapped positions and byte boundary: reconstruction must
  // stop after the returned item plus one byte-lookahead document, not cap rows.
  const data=basicQuiz();data.questions=Array.from({length:4},(_,i)=>({...data.questions[i%2],id:`byte-${i}`,prompt:"à".repeat(150_000)}));
  const b=await fixture(db,data);
  const removed=(await db.query("select version_id from private.revision_question_memberships where revision_id=$1 and question_id='byte-1'",[b.revisionId])).rows[0].version_id;
  b.generation=(await call(db,"apply",batch(b,[{id:"byte-1",expectedVersion:removed,remove:true}],{action:"edit"}))).generation;
  expect((await db.query("select count(*) n from private.revision_question_memberships where revision_id=$1",[b.revisionId])).rows[0].n).toBe("3");
  await install(original!);const old=await traversal(b,"original-byte",3);const snap=await snapshot(b);
  await install(readFileSync(migration,"utf8"));await reset(b);await traversal(b,"optimized",3,500,old,true);expect(await snapshot(b)).toEqual(snap);
  expect((await db.query(historySql)).rows).toEqual(history);
  await focusedCertificationRegressions(output);guard();
  report.state="bounded-reconstruction-corrected-small-validation-complete";
  report.stop="No 64k/twenty-revision run authorized here; assess residual attestation projection and stop for review.";sample();save();
 }catch(error){report.state="blocked";report.stop=stopped||`Correction diagnostic failed (${(error as {code?:string}).code??"assertion"}); inspect private evidence.`;save();throw new Error(`Document remediation stopped; private report ${output.path}`);}
 finally{if(timer)clearInterval(timer);try{await db?.query("rollback");}catch{/* preserve first failure */}await db?.end();await observer?.end();save();}
},600_000);
