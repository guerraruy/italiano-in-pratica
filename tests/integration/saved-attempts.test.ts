import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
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
const session = newAnonymousSession();
const headers = { origin: "http://localhost:3100", "content-type": "application/json", cookie: `${SESSION_COOKIE}=${session}` };
const filters = { category: ["articoli"] };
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
