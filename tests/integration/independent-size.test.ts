import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openIndependentFixture } from "@/tests/fixtures/independent-database";
import { subtopicQuiz } from "@/tests/fixtures/subtopics";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { readAttemptInput } from "@/lib/attempts/http";
import { persistAttempt } from "@/lib/attempts/persistence";
import { NextRequest } from "next/server";
import { validateQuizJson, type QuizImportV1 } from "@/lib/validation/import-schema";
let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
const session = newAnonymousSession();
const filters = { family: ["grammar"], category: ["preposizioni"], subtopic: ["luogo"] };
beforeAll(async () => { fixture = await openIndependentFixture(); });
afterAll(async () => { if (fixture) await fixture.close(); });
function answersFor(a: Awaited<ReturnType<typeof startAttempt>>, data = fixture.data) {
  return a.questions.map(q => { const source = data.questions.find(item=>item.id===q.id)!;return {questionId:q.id,answer:source.type==="multiple-choice"?source.correctOptionId:source.acceptedAnswers[0]}; });
}
it.each([12,24,48,"all"] as const)("starts %s from the published subtopic pool, signs, grades and retries", async attemptSize => {
  const input={editionId:fixture.editionId,filters,attemptSize,expectedCount:attemptSize==="all"?60:attemptSize};
  const a=await startAttempt(fixture.client(),input,session);
  expect(a.questions).toHaveLength(input.expectedCount);
  expect(a.questions.every(q=>q.metadata?.subtopic==="luogo")).toBe(true);
  expect(new Set(a.questions.map(q=>q.id)).size).toBe(a.questions.length);
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  const context=verifyAttempt(a.envelope,session);expect(context).toMatchObject({attemptSize,filters,revisionId:fixture.revisionId});
  const grade=await submitAttempt({envelope:a.envelope,answers:answersFor(a)},session);
  expect(grade).toMatchObject({total:input.expectedCount,correct:input.expectedCount,percentage:100});
  expect(grade.items.every(i=>i.correctAnswers.length&&i.explanation)).toBe(true);
  const retry=await startAttempt(fixture.client(),{...input,previousEnvelope:a.envelope},session);
  expect(retry.attemptId).not.toBe(a.attemptId);expect(retry.attemptSize).toBe(attemptSize);expect(retry.filters).toEqual(filters);
  expect(retry.questions).toHaveLength(a.questions.length);
  expect(retry.questions.map(q=>q.id)).not.toEqual(a.questions.map(q=>q.id));
  await expect(startAttempt(fixture.client(),{...input,attemptSize:attemptSize===12?24:12,previousEnvelope:a.envelope},session)).rejects.toThrow();
  await expect(startAttempt(fixture.client(),{...input,filters:{...filters,subtopic:["tempo"]},previousEnvelope:a.envelope},session)).rejects.toThrow();
  const [payload,signature]=a.envelope.split(".");const tampered=JSON.parse(Buffer.from(payload,"base64url").toString());tampered.attemptSize=attemptSize===12?24:12;
  expect(()=>verifyAttempt(`${Buffer.from(JSON.stringify(tampered)).toString("base64url")}.${signature}`,session)).toThrow();
});
it.each([0,-1,12.5,NaN,Infinity,100000,"24",null,{},[]])("rejects forged size %j before querying", async attemptSize => {
  await expect(startAttempt(fixture.client(),{editionId:fixture.editionId,filters,attemptSize},session)).rejects.toMatchObject({status:400});
});
it("rejects empty/unavailable/duplicate subtopics, forged IDs and mismatching counts", async()=>{
  for(const extra of [{filters:{...filters,subtopic:[]}},{filters:{...filters,subtopic:["forged"]}},{filters:{...filters,subtopic:["luogo","luogo"]}},{questionIds:["sotto-0"]},{expectedCount:100},{expectedCount:0}]) {
    await expect(startAttempt(fixture.client(),{editionId:fixture.editionId,filters,attemptSize:24,...extra},session)).rejects.toThrow();
  }
});
it("selects a multiple-subtopic union including unsubdivided, small pools and legacy full starts",async()=>{
  const a=await startAttempt(fixture.client(),{editionId:fixture.editionId,filters:{subtopic:["tempo","__unassigned"]},attemptSize:48},session);
  expect(a.questions).toHaveLength(48);expect(a.questions.every(q=>q.metadata?.subtopic!=="luogo")).toBe(true);
  const small=await startAttempt(fixture.client(),{editionId:fixture.editionId,filters:{subtopic:["__unassigned"]},attemptSize:24,expectedCount:1},session);
  expect(small.questions).toHaveLength(1);expect(small.attemptSize).toBe(24);
  const legacy=await startAttempt(fixture.client(),{editionId:fixture.editionId,filters:{}},session);
  expect(legacy.questions).toHaveLength(120);expect(verifyAttempt(legacy.envelope,session).attemptSize).toBeUndefined();
});
it("preserves grading and approved history at the original revision after a new revision is published",async()=>{
  const learner=await fixture.identity("student");const client=fixture.client();expect((await client.auth.signInWithPassword(learner)).error).toBeNull();
  const a=await startAttempt(client,{editionId:fixture.editionId,filters,attemptSize:12},session,learner.id);
  const next=randomUUID();
  await fixture.db.query("begin");
  try{
    await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,settings,filters) select $1,edition_id,2,title,settings,filters from edition_revisions where id=$2",[next,fixture.revisionId]);
    await fixture.db.query("insert into revision_questions select $1,question_id,position,type,prompt,metadata,options from revision_questions where revision_id=$2",[next,fixture.revisionId]);
    await fixture.db.query("insert into revision_answer_keys select $1,question_id,type,correct_option_id,accepted_answers,explanation from revision_answer_keys where revision_id=$2",[next,fixture.revisionId]);
    await fixture.db.query("update revision_answer_keys set correct_option_id=case when type='multiple-choice' then 'b' else null end,accepted_answers=case when type='text-input' then array['nuova risposta'] else null end where revision_id=$1",[next]);
    await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'draft-only',120,'text-input','Domanda soltanto in bozza.', $2)",[next,{category:"preposizioni",subtopic:"luogo"}]);
    await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,accepted_answers) values($1,'draft-only','text-input',array['bozza'])",[next]);
    const before=await startAttempt(fixture.client(),{editionId:fixture.editionId,filters:{},attemptSize:"all"},session);
    expect(before.revisionId).toBe(fixture.revisionId);expect(before.questions).toHaveLength(120);expect(before.questions.some(q=>q.id==="draft-only")).toBe(false);
    await fixture.db.query("update edition_revisions set status='published',published_at=now() where id=$1",[next]);
    await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2",[next,fixture.editionId]);
    await fixture.db.query("commit");
  }catch(e){await fixture.db.query("rollback");throw e;}
  const result=await submitAttempt({envelope:a.envelope,answers:answersFor(a)},session,undefined,(context,grade)=>persistAttempt(context,grade,async()=>client));
  expect(result).toMatchObject({correct:12,total:12,persistence:"saved"});
  const stored=await client.rpc("get_my_attempt",{target_id:a.attemptId});expect(stored.error).toBeNull();expect(stored.data).toMatchObject({item_count:12,correct_count:12});
  expect((await fixture.db.query("select revision_id from attempts where id=$1",[a.attemptId])).rows[0].revision_id).toBe(fixture.revisionId);
  const retry=await startAttempt(client,{editionId:fixture.editionId,filters,attemptSize:12,expectedCount:12,previousEnvelope:a.envelope},session);
  expect(retry.revisionId).toBe(next);expect(retry.attemptId).not.toBe(a.attemptId);
});
it("grades 1,770 mixed questions via existing bounded transport and rejects manipulated submissions",async()=>{
  const large=await openIndependentFixture(subtopicQuiz(false,1770));
  try{
    const a=await startAttempt(large.client(),{editionId:large.editionId,filters:{subtopic:["luogo","tempo"]},attemptSize:"all"},session);
    expect(a.questions).toHaveLength(1770);expect(a.envelope.startsWith("z_")).toBe(true);
    const body=JSON.stringify({envelope:a.envelope,answers:answersFor(a,large.data)});expect(Buffer.byteLength(body)).toBeLessThanOrEqual(2*1024*1024);
    const parsed=await readAttemptInput(new NextRequest("http://127.0.0.1:3100/api/attempts/submit",{method:"POST",headers:{"Content-Type":"application/json"},body}),2*1024*1024);
    expect(await submitAttempt(parsed,session)).toMatchObject({correct:1770,total:1770,percentage:100});
    for(const bad of [{...JSON.parse(body),answers:[]},{...JSON.parse(body),answers:answersFor(a,large.data).map(item=>({...item,questionId:"forged"}))},{...JSON.parse(body),score:100},{...JSON.parse(body),answers:answersFor(a,large.data).map(item=>({...item,answer:null}))}]) await expect(submitAttempt(bad,session)).rejects.toThrow();
    const blank = await submitAttempt({...JSON.parse(body),answers:answersFor(a,large.data).map(item=>({...item,answer:""}))},session);
    expect(blank).toMatchObject({correct:0,total:1770,attempted:0,percentage:0});
    expect(blank.items.every(item=>item.answer==="" && !item.correct)).toBe(true);
    await expect(submitAttempt({...JSON.parse(body),answers:answersFor(a,large.data).map(item=>({...item,answer:"opzione-forgiata"}))},session)).rejects.toThrow();
    await expect(submitAttempt(parsed,newAnonymousSession())).rejects.toThrow();
    await expect(readAttemptInput(new NextRequest("http://127.0.0.1:3100/api/attempts/submit",{method:"POST",headers:{"Content-Type":"application/json"},body:" ".repeat(65537)}))).rejects.toMatchObject({status:413});
    const retry=await startAttempt(large.client(),{editionId:large.editionId,filters:a.filters,attemptSize:"all",previousEnvelope:a.envelope,expectedCount:1770},session);
    expect(retry.questions).toHaveLength(1770);expect(retry.attemptId).not.toBe(a.attemptId);
  }finally{await large.close();}
},30000);

it("refuses technically oversized All envelopes before issuing an unusable attempt",async()=>{
  const data=subtopicQuiz(false,100);data.questions=data.questions.map(q=>({...q,id:randomBytes(1000).toString("hex")}));
  const large=await openIndependentFixture(data);
  try{await expect(startAttempt(large.client(),{editionId:large.editionId,filters:{},attemptSize:"all"},session)).rejects.toMatchObject({status:413});}
  finally{await large.close();}
});

it("refuses a valid maximum import whose compressible context exceeds the unchanged decompression cap",async()=>{
  const data: QuizImportV1 = {
    schemaVersion: 1,
    quiz: { slug: "independent-size-00000000-0000-4000-8000-000000000000", title: "Prova sintetica" },
    edition: { number: 1, title: "Prova sintetica", settings: { shuffleQuestions: true, shuffleOptions: false, correctionMode: "after-submit" } },
    filters: [],
    questions: [{ id: "x", type: "multiple-choice", prompt: "Scegli.", metadata: { category: "x" }, options: [{ id: "a", text: "Prima" }, { id: "b", text: "Seconda" }], correctOptionId: "b" }],
  };
  const question = data.questions[0];
  if (question.type !== "multiple-choice") throw new Error("Unexpected synthetic question type.");
  question.options[0].id = "a".repeat(2 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(data)) + 1);
  expect(Buffer.byteLength(JSON.stringify(data))).toBe(2 * 1024 * 1024);
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
  const large = await openIndependentFixture(data);
  try {
    const learner = await large.identity("student");
    const client = large.client();
    expect((await client.auth.signInWithPassword(learner)).error).toBeNull();
    // Keep failure output bounded even if the old issuer returns the huge item.
    const status = await startAttempt(client, { editionId: large.editionId, filters: { family: ["grammar"], category: ["x"] }, attemptSize: "all" }, session, learner.id)
      .then(() => 201, error => error.status);
    expect(status).toBe(413);
  } finally { await large.close(); }
});
