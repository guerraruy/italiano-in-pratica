import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { Client } from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { POST as start } from "@/app/api/attempts/start/route";
import { POST as submit } from "@/app/api/attempts/submit/route";
import { issueAttempt, newAnonymousSession, SESSION_COOKIE, verifyAttempt } from "@/lib/attempts/envelope";
import { submitAttempt } from "@/lib/attempts/submit";
import { getHistoryDetail } from "@/lib/history/queries";
import { persistAttempt } from "@/lib/attempts/persistence";
import { getDraftPreview } from "@/lib/admin/import";
import { saveDraft } from "@/lib/admin/editor";
import { publishDraft } from "@/lib/admin/publication";
import { createGradingClient } from "@/lib/supabase/grading";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: ReturnType<typeof fixture.client>;
let learner: Awaited<ReturnType<typeof fixture.identity>>;
let other: typeof learner;
const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID(), nextRevision = randomUUID();
const revisionIds: string[] = [revision, nextRevision];
let session = newAnonymousSession();
const headers = { origin: "http://localhost:3100", "content-type": "application/json", cookie: `${SESSION_COOKIE}=${session}` };
const filters = { category: ["articoli"] };
// Independent scenarios model separate browser sessions; keep production quotas
// unchanged and preserve one cookie throughout each scenario/replay/retry.
beforeEach(()=>{session=newAnonymousSession();headers.cookie=`${SESSION_COOKIE}=${session}`;});
async function signIn(user: typeof learner) { const c = fixture.client(); expect((await c.auth.signInWithPassword(user)).error).toBeNull(); return c; }
async function begin(previousEnvelope?: string): Promise<PublicAttempt> {
  const r = await start(new NextRequest("http://localhost:3100/api/attempts/start", { method: "POST", headers, body: JSON.stringify({ editionId: edition, filters, ...(previousEnvelope ? { previousEnvelope } : {}) }) }));
  expect(r.status).toBe(201); return r.json();
}
function input(a: PublicAttempt, answer = "  È  ") { return { envelope: a.envelope, answers: a.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? "a" : answer })) }; }
async function deliver(a: PublicAttempt, body: unknown = input(a)) {
  const r = await submit(new NextRequest("http://localhost:3100/api/attempts/submit", { method: "POST", headers, body: JSON.stringify(body) }));
  expect(r.headers.get("cache-control")).toBe("private, no-store"); return { status: r.status, result: await r.json() };
}
async function rows(id: string) { return {
  attempt: (await fixture.db.query("select * from public.attempts where id=$1", [id])).rows,
  answers: (await fixture.db.query("select * from public.attempt_answers where attempt_id=$1 order by position", [id])).rows,
}; }
async function trustedPayload(a: PublicAttempt) {
  const result = await submitAttempt(input(a), session);
  const context = verifyAttempt(a.envelope, session);
  return { learner_id: context.learnerId, attempt_id: a.attemptId, pinned_edition: a.edition.id, pinned_revision: a.revisionId,
    selected_filters: a.filters, started_seconds: a.createdAt, total_items: result.total, correct_items: result.correct,
    graded_items: result.items.map((item, index) => ({ questionId: item.questionId, answer: item.answer, correct: item.correct, optionOrder: context.items[index].optionIds ?? null })) };
}
beforeAll(async () => {
  fixture = await openAdminAuthFixture(); learner = await fixture.identity("student"); other = await fixture.identity("student"); client = await signIn(learner);
  await fixture.db.query("insert into public.quizzes(id,slug,title,primary_category) values ($1,$2,'Prova salvataggio','grammar:articoli')", [quiz, `saved-${quiz}`]);
  await fixture.db.query("insert into public.quiz_editions(id,quiz_id,number) values ($1,$2,1)", [edition, quiz]);
  for (const [i, id] of [revision, nextRevision].entries()) {
    await fixture.db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) values ($1,$2,$3,'Prova salvataggio',$4)", [id, edition, i+1, { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" }]);
    await fixture.db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values
      ($1,'typed',0,'text-input','Completa la frase.', '{"category":"articoli"}',null),
      ($1,'choice',1,'multiple-choice','Scegli la parola.', '{"category":"articoli"}','[{"id":"a","text":"lo"},{"id":"b","text":"gli"}]')`, [id]);
    await fixture.db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,correct_option_id,explanation) values
      ($1,'typed','text-input',$2,null,'Spiegazione privata salvataggio'),
      ($1,'choice','multiple-choice',null,$3,'Spiegazione privata scelta')`, [id, [i ? "nuova" : "è"], i ? "b" : "a"]);
    await fixture.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [id]);
  }
  await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
});
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("delete from public.attempts where edition_id=$1", [edition]);
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from public.${table} where revision_id=any($1::uuid[])`, [revisionIds]);
    await fixture.db.query("delete from public.edition_revisions where edition_id=$1", [edition]);
    await fixture.db.query("delete from public.quiz_editions where id=$1", [edition]); await fixture.db.query("delete from public.quizzes where id=$1", [quiz]);
    await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
it("saves the trusted complete result, ownership, exact revision, raw answers and displayed orders", async () => {
  const a = await begin(); const r = await deliver(a); expect(r.status).toBe(200);
  expect(r.result).toMatchObject({ total: 2, correct: 2, percentage: 100, persistence: "saved" });
  const stored = await rows(a.attemptId); expect(stored.attempt).toHaveLength(1); expect(stored.answers).toHaveLength(2);
  expect(stored.attempt[0]).toMatchObject({ user_id: learner.id, edition_id: edition, revision_id: revision, item_count: 2, correct_count: 2, filters });
  expect(stored.attempt[0].started_at.getTime()).toBe(a.createdAt*1000);
  expect(stored.attempt[0].submitted_at.getTime()).toBeGreaterThanOrEqual(a.createdAt*1000);
  expect(stored.answers.map(row => ({ questionId: row.question_id, answer: row.response, correct: row.is_correct }))).toEqual(r.result.items.map((item: { questionId: string; answer: string; correct: boolean }) => ({ questionId: item.questionId, answer: item.answer, correct: item.correct })));
  for (const [i,q] of a.questions.entries()) expect(stored.answers[i]).toMatchObject({ revision_id: revision, position: i, option_order: q.type === "multiple-choice" ? q.options.map(o => o.id) : null });
  expect((await client.from("attempts").select("id").eq("id",a.attemptId)).data).toEqual([{ id: a.attemptId }]);
});
it.each([[], ["choice"], ["typed"], ["choice", "typed"]].map(missing=>({missing})))("saves and reconstructs every selected question with unanswered IDs $missing", async ({missing}) => {
  const a = await begin();
  const body = { envelope: a.envelope, answers: input(a).answers.map(item => missing.includes(item.questionId) ? { ...item, answer: item.questionId === "choice" ? "" : " \t\u00a0\ufeff " } : item) };
  const r = await deliver(a, body);
  expect(r.status).toBe(200); expect(r.result).toMatchObject({ total: 2, attempted: 2-missing.length, correct: 2-missing.length, percentage: (2-missing.length)/2*100, persistence: "saved" });
  const stored = await rows(a.attemptId); expect(stored.attempt).toHaveLength(1); expect(stored.answers).toHaveLength(2);
  expect(stored.answers.map(x => x.response)).toEqual(body.answers.map(x => x.answer));
  const history = (await getHistoryDetail(a.attemptId))!;
  const { persistence: _persistence, ...grade } = r.result; void _persistence;
  expect(history.result).toEqual(grade);
  expect(history.questions.map(q => q.id)).toEqual(a.questions.map(q => q.id));
  for (const [i,q] of a.questions.entries()) expect(stored.answers[i].option_order).toEqual(q.type === "multiple-choice" ? q.options.map(o => o.id) : null);
  expect((await deliver(a, body)).result).toEqual(r.result); expect(await rows(a.attemptId)).toEqual(stored);
  const retry = await begin(a.envelope); expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.filters).toEqual(a.filters);
  expect((await deliver(retry)).result.persistence).toBe("saved"); expect(await rows(a.attemptId)).toEqual(stored);
});
it.each(["", ...[9,10,11,12,13,32,160,5760,...Array.from({length:11},(_,i)=>8192+i),8232,8233,8239,8287,12288,65279].map(code=>String.fromCodePoint(code))])("persists exact ECMAScript blank %j as unanswered for both formats", async blank => {
  expect(normalizeAnswer(blank)).toBe(""); const a=await begin();
  const body={envelope:a.envelope,answers:a.questions.map(q=>({questionId:q.id,answer:blank}))};
  const r=await deliver(a,body); expect(r.result).toMatchObject({total:2,attempted:0,correct:0,percentage:0,persistence:"saved"});
  expect((await rows(a.attemptId)).answers.map(x=>x.response)).toEqual([blank,blank]);
  expect((await getHistoryDetail(a.attemptId))?.result).toMatchObject({attempted:0,correct:0,total:2});
});
it("keeps incomplete history pinned after a new active revision and rejects conflicting blank replay", async()=>{
  const a=await begin(); const body={envelope:a.envelope,answers:input(a).answers.map(x=>x.questionId==="choice"?{...x,answer:""}:x)};
  expect((await deliver(a,body)).result.persistence).toBe("saved"); const before=(await getHistoryDetail(a.attemptId))!;
  try {
    await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2",[nextRevision,edition]);
    expect(await getHistoryDetail(a.attemptId)).toEqual(before);
    expect((await deliver(a,body)).result.persistence).toBe("saved");
    expect((await deliver(a)).result.persistence).toBe("conflict");
    expect(await getHistoryDetail(a.attemptId)).toEqual(before);
  }finally{await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2",[revision,edition]);}
});
it("duplicate HTTP deliveries, concurrent deliveries and a lost acknowledgment resolve to the same immutable rows", async () => {
  const a = await begin(); const deliveries = await Promise.all([deliver(a),deliver(a),deliver(a)]);
  expect(deliveries.every(r => r.status===200 && r.result.persistence==="saved")).toBe(true);
  const before = await rows(a.attemptId); expect((await deliver(a)).result.persistence).toBe("saved");
  expect(await rows(a.attemptId)).toEqual(before); expect(before.attempt).toHaveLength(1); expect(before.answers).toHaveLength(2);
});
it("conflicting answers cannot replace a saved result; retry gets a separate identity", async () => {
  const a = await begin(); await deliver(a); const before = await rows(a.attemptId);
  const conflict = await deliver(a,input(a,"errata")); expect(conflict.result).toMatchObject({ correct: 1, persistence: "conflict" });
  expect(await rows(a.attemptId)).toEqual(before);
  const retry = await begin(a.envelope); expect(retry.attemptId).not.toBe(a.attemptId);
  expect((await deliver(retry)).result.persistence).toBe("saved"); expect((await rows(retry.attemptId)).attempt).toHaveLength(1);
});
it.each(["pending", "rejected", "suspended", "unverified", "admin", "guest"])("%s can start/grade/retry without private writes", async status => {
  const previous = client;
  try {
    if (status==="guest") client=fixture.client();
    else {
      const user=await fixture.identity(status==="admin"?"admin":"student",["pending","rejected","suspended"].includes(status)?status:"approved");
      client=await signIn(user);
      if(status==="unverified") await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1",[user.id]);
    }
    const a=await begin(); expect(verifyAttempt(a.envelope,session).learnerId).toBeUndefined();
    expect((await deliver(a)).result).toMatchObject({ correct:2, persistence:"not-saved" });
    const retry=await begin(a.envelope); expect(retry.attemptId).not.toBe(a.attemptId);
    expect((await rows(a.attemptId)).attempt).toEqual([]);
    expect((await client.from("revision_answer_keys").select("*")).data??[]).toEqual(status==="admin"?expect.any(Array):[]);
  } finally { client=previous; }
});
it("does not claim guest/restricted attempts after later login/approval, or transfer an active attempt to another account",async()=>{
  client=fixture.client(); const guest=await begin(); client=await signIn(learner);
  expect((await deliver(guest)).result.persistence).toBe("not-saved");
  const restricted=await fixture.identity("student","pending"); client=await signIn(restricted); const pending=await begin();
  await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[restricted.id]);
  expect((await deliver(pending)).result.persistence).toBe("not-saved");
  client=await signIn(learner); const a=await begin(); client=await signIn(other);
  expect((await deliver(a)).result).toMatchObject({correct:2,persistence:"ineligible"});
  expect((await rows(a.attemptId)).attempt).toEqual([]); client=await signIn(learner);
});
it.each(["suspended","pending","rejected","verification","logout","invalid-session"])("live %s after start denies saving while preserving public grading",async state=>{
  client=await signIn(learner); const a=await begin();
  try {
    if(["suspended","pending","rejected"].includes(state)) await fixture.db.query("update public.profiles set approval_status=$1 where id=$2",[state,learner.id]);
    else if(state==="verification") await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1",[learner.id]);
    else if(state==="logout") { await client.auth.signOut(); }
    else client=fixture.client();
    expect((await deliver(a)).result).toMatchObject({correct:2,persistence:"ineligible"});
    expect((await rows(a.attemptId)).attempt).toEqual([]);
    if(state==="suspended") {
      await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[learner.id]);
      expect((await deliver(a)).result.persistence).toBe("saved");
    }
  } finally {
    await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1",[learner.id]);
    await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[learner.id]); client=await signIn(learner);
  }
});
it.each([{ userId:"forged" },{approval_status:"approved"},{role:"student"},{score:100},{correct:true},{revisionId:nextRevision},{questionIds:["typed"]}])("rejects client authority %j before saving",async forged=>{
  const a=await begin(); expect((await deliver(a,{...input(a),...forged})).status).toBe(400); expect((await rows(a.attemptId)).attempt).toEqual([]);
});
it("rejects forged correctness, question IDs, signed owner/revision tampering and expired envelopes",async()=>{
  const a=await begin();
  for(const answers of [input(a).answers.map(x=>({...x,correct:true})),input(a).answers.map(x=>({...x,questionId:"foreign"}))]) expect((await deliver(a,{envelope:a.envelope,answers})).status).toBe(400);
  const [payload,sig]=a.envelope.split("."); const context=JSON.parse(Buffer.from(payload,"base64url").toString());
  for(const change of [{learnerId:other.id},{revisionId:nextRevision}]) expect((await deliver(a,{...input(a),envelope:Buffer.from(JSON.stringify({...context,...change})).toString("base64url")+"."+sig})).status).toBe(400);
  const expired=issueAttempt(edition,revision,filters,a.questions,session,Math.floor(Date.now()/1000)-7200,learner.id);
  expect((await deliver(a,{...input(a),envelope:expired.envelope})).status).toBe(400); expect((await rows(a.attemptId)).attempt).toEqual([]);
});
it("protects own rows with live RLS; cross-user read/write, direct score forgery and RPC calls are denied",async()=>{
  client=await signIn(learner); const a=await begin(); await deliver(a);
  const another=await signIn(other);
  expect((await another.from("attempts").select("*").eq("id",a.attemptId)).data).toEqual([]);
  expect((await another.from("attempt_answers").select("*").eq("attempt_id",a.attemptId)).data).toEqual([]);
  for(const c of [another,client,fixture.client()]) {
    expect((await c.rpc("save_graded_attempt",await trustedPayload(a))).error).not.toBeNull();
    expect((await c.from("attempts").update({correct_count:0}).eq("id",a.attemptId)).error).not.toBeNull();
    expect((await c.from("attempt_answers").update({is_correct:false}).eq("attempt_id",a.attemptId)).error).not.toBeNull();
    expect((await c.from("attempts").insert({user_id:other.id,edition_id:edition,revision_id:revision,item_count:2,correct_count:2})).error).not.toBeNull();
  }
  for(const status of ["pending","rejected","suspended"]) {
    await fixture.db.query("update public.profiles set approval_status=$1 where id=$2",[status,learner.id]);
    for(const table of ["attempts","attempt_answers"]) expect((await client.from(table).select("*")).data).toEqual([]);
  }
  await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[learner.id]);
  expect((await client.from("attempts").select("id").eq("id",a.attemptId)).data).toHaveLength(1);
  const trusted=createGradingClient(); for(const table of ["attempts","attempt_answers","revision_answer_keys"]) expect((await trusted.from(table).select("*")).error).not.toBeNull();
});
it("database eligibility catches suspension between server authorization and write",async()=>{
  const a=await begin(); const payload=await trustedPayload(a);
  try { await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1",[learner.id]);
    expect((await createGradingClient().rpc("save_graded_attempt",payload)).error?.code).toBe("42501"); expect((await rows(a.attemptId)).attempt).toEqual([]);
  } finally { await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[learner.id]); }
});
it("database failures retain already graded corrections and never acknowledge a save",async()=>{
  const a=await begin(); const result=await submitAttempt(input(a),session); const context=verifyAttempt(a.envelope,session);
  const failing=fixture.client(); vi.spyOn(failing,"rpc").mockResolvedValue({data:null,error:Object.assign(new Error("PRIVATE_DATABASE_DETAIL"),{code:"XX000",details:"",hint:"",toJSON:()=>({name:"PostgrestError",message:"PRIVATE_DATABASE_DETAIL",details:"",hint:"",code:"XX000"})}),count:null,status:500,statusText:"failure",success:false});
  expect(await persistAttempt(context,result,async()=>client,()=>failing)).toBe("failed");
  const complete=await submitAttempt(input(a),session,undefined,(c,r)=>persistAttempt(c,r,async()=>client,()=>failing));
  expect(complete).toMatchObject({...result,persistence:"failed"}); expect(JSON.stringify(complete)).not.toContain("PRIVATE_DATABASE_DETAIL");
  expect((await rows(a.attemptId)).attempt).toEqual([]);
  expect(await persistAttempt(context,result,async()=>client)).toBe("saved");
});
it.each(["attempts","attempt_answers"])("late %s failure rolls back every row in the transaction",async table=>{
  const a=await begin(); const payload=await trustedPayload(a); const db=new Client({connectionString:process.env.TEST_DATABASE_URL}); await db.connect();
  try { await db.query("begin");
    await db.query(`create function public.saved_test_failure() returns trigger language plpgsql as $$ begin raise exception 'synthetic failure' using errcode='23514'; end $$`);
    await db.query(`create trigger saved_test_failure after insert on public.${table} for each row execute function public.saved_test_failure()`);
    await db.query("set local role service_role"); await db.query("savepoint writing");
    await expect(db.query("select public.save_graded_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9)",Object.values({...payload,graded_items:JSON.stringify(payload.graded_items)}))).rejects.toMatchObject({code:"23514"});
    await db.query("rollback to savepoint writing"); await db.query("reset role");
    expect((await db.query("select * from public.attempts where id=$1",[a.attemptId])).rows).toEqual([]);
    expect((await db.query("select * from public.attempt_answers where attempt_id=$1",[a.attemptId])).rows).toEqual([]);
  } finally { await db.query("rollback"); await db.end(); }
});
it("rejects FK/count/score/selection inconsistencies atomically and cannot substitute owner or revision on replay",async()=>{
  const a=await begin(), payload=await trustedPayload(a); const rpc=(p:object)=>createGradingClient().rpc("save_graded_attempt",{...payload,...p});
  for(const extra of [{pinned_revision:randomUUID()},{pinned_edition:randomUUID()},{total_items:3},{correct_items:1},{graded_items:payload.graded_items.slice(1)},{graded_items:payload.graded_items.map(x=>({...x,questionId:"foreign"}))},{graded_items:payload.graded_items.map(x=>({...x,optionOrder:["fake","a"]}))}]) {
    expect((await rpc(extra)).error).not.toBeNull(); expect((await rows(a.attemptId)).attempt).toEqual([]);
  }
  expect((await rpc({})).error).toBeNull(); const before=await rows(a.attemptId);
  for(const extra of [{learner_id:other.id},{pinned_revision:nextRevision},{selected_filters:{}},{started_seconds:a.createdAt-1}]) expect((await rpc(extra)).error?.code).toBe("23505");
  expect(await rows(a.attemptId)).toEqual(before);
});
it("pins the approved learner's revision through actual admin correction, editing and publication", async () => {
  const original = client;
  const a = await begin();
  expect((await deliver(a)).result).toMatchObject({ correct: 2, persistence: "saved" });
  const historical = (await getHistoryDetail(a.attemptId))!;
  expect(historical.questions.map(q => ({ id: q.id, prompt: q.prompt }))).toEqual(a.questions.map(q => ({ id: q.id, prompt: q.prompt })));
  expect(historical.result).toMatchObject({ correct: 2, total: 2 });
  try {
    const admin = await fixture.identity();
    client = await signIn(admin);
    const correction = await client.rpc("create_quiz_correction", { source_id: revision });
    expect(correction.error).toBeNull();
    const correctedId = correction.data as string;
    revisionIds.push(correctedId);
    const preview = await getDraftPreview(correctedId);
    preview.data.questions = preview.data.questions.map(question => question.type === "multiple-choice"
      ? { ...question, prompt: `${question.prompt} Correzione pubblicata.`, correctOptionId: "b" }
      : { ...question, prompt: `${question.prompt} Correzione pubblicata.`, acceptedAnswers: ["nuova"] });
    expect((await saveDraft(correctedId, preview.version, JSON.stringify(preview.data))).success).toBe(true);
    const ready = await getDraftPreview(correctedId);
    expect(await publishDraft(correctedId, { version: ready.version, activeRevisionId: ready.activeRevisionId })).toEqual({ success: true });
    client = original;
    expect((await deliver(a)).result).toMatchObject({ correct: 2, persistence: "saved" });
    const before = await rows(a.attemptId);
    expect(before.attempt[0].revision_id).toBe(revision);
    const fresh = await begin();
    expect(fresh.revisionId).toBe(correctedId);
    expect(fresh.questions.every(question => question.prompt.endsWith("Correzione pubblicata."))).toBe(true);
    expect(await getHistoryDetail(a.attemptId)).toEqual(historical);
    expect((await deliver(fresh)).result).toMatchObject({ correct: 0, persistence: "saved" });
    for (const visibility of ["unpublished", "archived"]) {
      await fixture.db.query("update public.quiz_editions set visibility=$1 where id=$2", [visibility, edition]);
      expect((await deliver(a)).result).toMatchObject({ correct: 2, persistence: "saved" });
      expect(await rows(a.attemptId)).toEqual(before);
      expect(await getHistoryDetail(a.attemptId)).toEqual(historical);
    }
  } finally {
    client = original;
    await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
  }
});
it("a restricted replay after a lost acknowledgment does not falsely deny a previous save or alter it", async () => {
  const a = await begin();
  expect((await deliver(a)).result.persistence).toBe("saved");
  const before = await rows(a.attemptId);
  try {
    await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1", [learner.id]);
    expect((await deliver(a)).result).toMatchObject({ correct: 2, persistence: "ineligible" });
    expect(await rows(a.attemptId)).toEqual(before);
    expect((await client.from("attempts").select("id").eq("id", a.attemptId)).data).toEqual([]);
  } finally {
    await fixture.db.query("update public.profiles set approval_status='approved' where id=$1", [learner.id]);
  }
});
it("keeps answer keys absent from starts and grants only the scoped postgres-owned definer",async()=>{
  const a=await begin(); expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|Spiegazione privata/);
  expect((await client.from("revision_answer_keys").select("*")).data).toEqual([]);
  const fn=(await fixture.db.query("select p.prosecdef,p.proconfig,r.rolname from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='public.save_graded_attempt(uuid,uuid,uuid,uuid,jsonb,bigint,integer,integer,jsonb)'::regprocedure")).rows[0];
  expect(fn).toMatchObject({prosecdef:true,rolname:"postgres"}); expect(fn.proconfig).toContain('search_path=""');
});

it("preserves SQL integrity for blank-correct, invalid choices, forged membership, counts and option order",async()=>{
  const a=await begin(), payload=await trustedPayload(a);
  for(const extra of [
    {graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:true}))},
    {graded_items:payload.graded_items.map(x=>({...x,answer:"\u00a0\ufeff",correct:true}))},
    {graded_items:payload.graded_items.map(x=>x.optionOrder?{...x,answer:"foreign"}:x)},
    {correct_items:0,graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:false,questionId:"foreign"}))},
    {correct_items:0,graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:false,optionOrder:x.optionOrder?["fake","a"]:null}))},
    {correct_items:1,graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:false}))},
    {correct_items:0,graded_items:payload.graded_items.map(x=>({...x,answer:null,correct:false}))},
  ]) {expect((await createGradingClient().rpc("save_graded_attempt",{...payload,...extra})).error).not.toBeNull();expect(await rows(a.attemptId)).toEqual({attempt:[],answers:[]});}
});
it("retains erasure exclusion for otherwise valid incomplete saves",async()=>{
  const a=await begin(), payload=await trustedPayload(a);
  try {
    await fixture.db.query("insert into private.account_erasure_requests(user_id) values($1)",[learner.id]);
    const result=await createGradingClient().rpc("save_graded_attempt",{...payload,correct_items:0,graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:false}))});
    expect(result.error?.code).toBe("42501");expect(await rows(a.attemptId)).toEqual({attempt:[],answers:[]});
    await expect(getHistoryDetail(a.attemptId)).rejects.toMatchObject({status:403});
  }finally{await fixture.db.query("delete from private.account_erasure_requests where user_id=$1",[learner.id]);}
});
it("recovers an incomplete save after a transient failure and resolves concurrent duplicate deliveries",async()=>{
  const a=await begin(), body={envelope:a.envelope,answers:input(a).answers.map(x=>x.questionId==="choice"?{...x,answer:""}:x)};
  const grade=await submitAttempt(body,session), context=verifyAttempt(a.envelope,session);
  const failing=fixture.client();vi.spyOn(failing,"rpc").mockRejectedValue(new Error("synthetic unavailable"));
  expect(await persistAttempt(context,grade,async()=>client,()=>failing)).toBe("failed");expect(await rows(a.attemptId)).toEqual({attempt:[],answers:[]});
  const results=await Promise.all([deliver(a,body),deliver(a,body)]);expect(results.every(r=>r.result.persistence==="saved")).toBe(true);
  const stored=await rows(a.attemptId);expect(stored.attempt).toHaveLength(1);expect(stored.answers).toHaveLength(2);
  expect((await deliver(a,body)).result.persistence).toBe("saved");expect(await rows(a.attemptId)).toEqual(stored);
});
it("upgrades the populated erasure-aware function without row/security changes and rolls back safely",async()=>{
  const migration=readFileSync("supabase/migrations/20261112000000_incomplete_attempt_persistence.sql","utf8");
  const old=readFileSync("supabase/migrations/20261104020000_account_erasure.sql","utf8").split("create or replace function public.save_graded_attempt(")[1].split("\nrevoke all")[0];
  const signature="public.save_graded_attempt(uuid,uuid,uuid,uuid,jsonb,bigint,integer,integer,jsonb)";
  const definition=async()=> (await fixture.db.query("select pg_get_functiondef(oid) definition,proowner,proacl::text,prosecdef,proconfig from pg_proc where oid=$1::regprocedure",[signature])).rows[0];
  const state=async()=>{
    const result=[];
    for(const row of (await fixture.db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth','supabase_migrations') order by 1,2")).rows){
      const q=(v:string)=>'"'+v.replaceAll('"','""')+'"';
      const f=(await fixture.db.query(`select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) hash from ${q(row.schemaname)}.${q(row.tablename)} t`)).rows[0];result.push({...row,...f});
    }return result;
  };
  const security=async()=> (await fixture.db.query("select md5(jsonb_build_object('policies',(select jsonb_agg(to_jsonb(p) order by oid) from pg_policy p),'constraints',(select jsonb_agg(to_jsonb(c) order by oid) from pg_constraint c),'relations',(select jsonb_agg(jsonb_build_array(oid,relowner,relacl,relrowsecurity,relforcerowsecurity) order by oid) from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace)),'routines',(select jsonb_agg(jsonb_build_array(oid,proowner,proacl,prosrc,proconfig,prosecdef) order by oid) from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and oid<>$1::regprocedure))::text) hash",[signature])).rows[0].hash;
  const a=await begin(),payload=await trustedPayload(a);payload.correct_items=0;payload.graded_items=payload.graded_items.map(x=>({...x,answer:"",correct:false}));
  const probe=async(p=payload)=>{await fixture.db.query("savepoint rpc_probe");try{
    await fixture.db.query("set local role service_role");
    return await fixture.db.query("select public.save_graded_attempt($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb) id",[p.learner_id,p.attempt_id,p.pinned_edition,p.pinned_revision,JSON.stringify(p.selected_filters),p.started_seconds,p.total_items,p.correct_items,JSON.stringify(p.graded_items)]).then(r=>({id:r.rows[0].id}),e=>({code:e.code}));
  }finally{await fixture.db.query("rollback to savepoint rpc_probe");await fixture.db.query("release savepoint rpc_probe");}};
  const initial=await definition();const initialRows=await state();
  await fixture.db.query("begin");try{
    await fixture.db.query("create or replace function public.save_graded_attempt("+old);
    expect(await probe()).toEqual({code:"23514"});
    const variants=["È"," È ","x"," \u200b ","\u0085","x".repeat(10001)].map(answer=>{
      const graded_items=payload.graded_items.map(x=>({...x,answer:x.optionOrder?"a":answer,correct:x.optionOrder?true:normalizeAnswer(answer)==="è"}));
      return {...payload,graded_items,correct_items:graded_items.filter(x=>x.correct).length};
    });
    const oldOutcomes=[];for(const variant of variants)oldOutcomes.push(await probe(variant));
    const previous=await definition(),before=await state(),catalog=await security();
    expect((await fixture.db.query("select count(*)::int n from attempts")).rows[0].n).toBeGreaterThan(0);
    await fixture.db.query(migration);await fixture.db.query(migration);
    const after=await definition();const {definition:_old,...oldMeta}=previous;const {definition:_new,...newMeta}=after;void _old;void _new;
    expect(newMeta).toEqual(oldMeta);expect(await state()).toEqual(before);expect(await security()).toBe(catalog);
    expect(await probe()).toEqual({id:a.attemptId});
    const newOutcomes=[];for(const variant of variants)newOutcomes.push(await probe(variant));expect(newOutcomes).toEqual(oldOutcomes);
  }finally{await fixture.db.query("rollback");}
  expect(await definition()).toEqual(initial);expect(await state()).toEqual(initialRows);
  const versions=(await fixture.db.query("select version from supabase_migrations.schema_migrations order by version")).rows.map(x=>x.version);
  expect(versions).toEqual(readdirSync("supabase/migrations").filter(x=>x.endsWith('.sql')).map(x=>x.split('_')[0]).sort());
});

it.each(["pending","rejected","suspended","unverified"])("denies incomplete persistence for live %s eligibility",async(status)=>{
  const a=await begin(),payload=await trustedPayload(a);const body={envelope:a.envelope,answers:a.questions.map(q=>({questionId:q.id,answer:""}))};
  const verified=(await fixture.db.query("select email_confirmed_at from auth.users where id=$1",[learner.id])).rows[0].email_confirmed_at;
  try{
    if(status==="unverified")await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1",[learner.id]);
    else await fixture.db.query("update profiles set approval_status=$1 where id=$2",[status,learner.id]);
    expect((await createGradingClient().rpc("save_graded_attempt",{...payload,correct_items:0,graded_items:payload.graded_items.map(x=>({...x,answer:"",correct:false}))})).error?.code).toBe("42501");
    expect((await deliver(a,body)).result).toMatchObject({total:2,attempted:0,correct:0,persistence:"ineligible"});
    expect(await rows(a.attemptId)).toEqual({attempt:[],answers:[]});
    await expect(getHistoryDetail(a.attemptId)).rejects.toMatchObject({status:403});
  }finally{
    await fixture.db.query("update auth.users set email_confirmed_at=$1 where id=$2",[verified,learner.id]);
    await fixture.db.query("update profiles set approval_status='approved' where id=$1",[learner.id]);
  }
});
it.each(["conjugation","pronouns"])("saves partial %s attempts through the same signed grading/history workflow",async(family)=>{
  const group=(await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=$1 and e.number=1",[family==="conjugation"?"ripasso-sintetico":"pronomi"])).rows[0].id;
  const selected=family==="conjugation"?{family:["conjugation"],verb:["andare"],tense:["presente"]}:{family:["pronouns"],category:["direct-unstressed"]};
  const r=await start(new NextRequest("http://localhost:3100/api/attempts/start",{method:"POST",headers,body:JSON.stringify({editionId:group,filters:selected})}));expect(r.status).toBe(201);const a:PublicAttempt=await r.json();
  expect(a.questions).toHaveLength(family==="conjugation"?6:8);
  const keys=(await fixture.db.query("select question_id,accepted_answers,correct_option_id from revision_answer_keys where revision_id=$1",[a.revisionId])).rows;
  const body={envelope:a.envelope,answers:a.questions.map((q,i)=>{const key=keys.find(x=>x.question_id===q.id);return {questionId:q.id,answer:i===0?"":q.type==="text-input"?key.accepted_answers[0]:key.correct_option_id};})};
  const result=await deliver(a,body);expect(result.status).toBe(200);expect(result.result).toMatchObject({total:a.questions.length,correct:a.questions.length-1,attempted:a.questions.length-1,persistence:"saved"});
  const detail=(await getHistoryDetail(a.attemptId))!;expect(detail.result.items).toEqual(result.result.items);expect(detail.result.attempted).toBe(a.questions.length-1);
});
