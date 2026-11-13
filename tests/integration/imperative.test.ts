import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { imperativeQuiz, imperativeMixedQuiz } from "@/tests/fixtures/imperative";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { saveImport, getDraftPreview, getPublishedRevisionPreview } from "@/lib/admin/import";
import { previewIncremental, applyIncremental } from "@/lib/admin/incremental";
import { publishDraft } from "@/lib/admin/publication";
import { saveDraft } from "@/lib/admin/editor";
import { createCorrection } from "@/lib/admin/revisions";
import { exportConjugationCoverage } from "@/lib/admin/coverage";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { persistAttempt } from "@/lib/attempts/persistence";
import { getHistoryDetail, getProgress } from "@/lib/history/queries";
import { metadataSchemaV1 } from "@/lib/validation/import-schema";


import type { QuizImportV1 } from "@/lib/validation/import-schema";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: ReturnType<typeof fixture.client>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
async function setup(data: QuizImportV1, publish = true) {
  data = structuredClone(data); data.quiz.slug = `imperative-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste"); if (!saved.success) throw Error(JSON.stringify(saved));
  const draft = await getDraftPreview(saved.id);
  if (publish) expect(await publishDraft(saved.id, { version: draft.version, activeRevisionId: null })).toEqual({ success: true });
  return { id: saved.id, group: draft.editionId, data };
}
async function publish(id: string) { const d = await getDraftPreview(id); return publishDraft(id, { version: d.version, activeRevisionId: d.activeRevisionId }); }
const session = newAnonymousSession();
beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client(); expect((await client.auth.signInWithPassword(admin)).error).toBeNull(); });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    const ids = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows.map(r => r.id);
    await fixture.db.query("delete from attempt_answers where attempt_id in(select id from attempts where edition_id=any($1::uuid[]))", [ids]);
    await fixture.db.query("delete from attempts where edition_id=any($1::uuid[])", [ids]);
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select id from edition_revisions where edition_id=any($1::uuid[]))`, [ids]);
    await fixture.db.query("delete from edition_revisions where edition_id=any($1::uuid[])", [ids]);
    await fixture.db.query("delete from quiz_editions where id=any($1::uuid[])", [ids]); await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});

it.each([undefined, "affirmative", "negative"] as const)("trusted imperative %s: publication, private keys, signed filters, grading and fresh retry", async polarity => {
  const s = await setup(imperativeQuiz(["andare"]));
  const filters = { family: ["conjugation"], verb: ["andare"], tense: ["imperativo"], ...(polarity ? { polarity: [polarity] } : {}) };
  const a = await startAttempt(fixture.client(), { editionId: s.group, filters }, session);
  expect(a.questions).toHaveLength(polarity ? 4 : 8);
  expect(verifyAttempt(a.envelope, session)).toMatchObject({ revisionId: s.id, filters });
  expect(new Set(a.questions.map(q => q.metadata?.person))).toEqual(new Set(["tu", "Lei", "noi", "voi"]));
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|explanation|risposta sintetica/);
  expect((await fixture.client().from("revision_answer_keys").select("*").eq("revision_id", s.id)).error?.code).toBe("42501");
  const answers = a.questions.map(q => ({ questionId: q.id, answer: "risposta sintetica imperativa" }));
  expect(await submitAttempt({ envelope: a.envelope, answers }, session)).toMatchObject({ correct: a.questions.length, percentage: 100 });
  expect(await submitAttempt({ envelope: a.envelope, answers: answers.map(x => ({ ...x, answer: "" })) }, session)).toMatchObject({ attempted: 0, correct: 0, percentage: 0 });
  for (const body of [{ envelope: a.envelope, answers: [{ questionId: "forged", answer: "x" }] }, { envelope: a.envelope, answers, score: 100 }]) await expect(submitAttempt(body, session)).rejects.toThrow();
  await expect(submitAttempt({ envelope: a.envelope.slice(0,-1) + (a.envelope.endsWith("a") ? "b" : "a"), answers }, session)).rejects.toThrow();
  const retry = await startAttempt(fixture.client(), { editionId: s.group, filters, previousEnvelope: a.envelope }, session);
  expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.filters).toEqual(a.filters);
  expect(retry.questions.map(q => q.id)).not.toEqual(a.questions.map(q => q.id));
  expect(await exportConjugationCoverage(s.group)).toMatchObject({ paradigm: "imperative-four-person", requiredPersons: ["tu", "Lei", "noi", "voi"], coverageComplete: true, combinations: [expect.objectContaining({ polarity: "affirmative", requiredCount: 4 }), expect.objectContaining({ polarity: "negative", requiredCount: 4 })] });
});
it("appends to an existing group without overwriting the original published snapshot", async () => {
  const s = await setup(multiConjugationQuiz(["andare"], ["presente"], 1));
  const original = await getPublishedRevisionPreview(s.id);
  const raw = JSON.stringify(imperativeQuiz(["andare"]));
  const preview = await previewIncremental(s.group, raw, "paste"); expect(preview).toMatchObject({ success: true, publishable: true, summary: { total: 14 } });
  if (!preview.success) throw Error("preview");
  const saved = await applyIncremental(s.group, raw, "paste", preview.token); expect(saved.success).toBe(true); if (!saved.success) throw Error("append");
  const draft = await getDraftPreview(saved.id); expect(draft.data.questions.slice(0,6)).toEqual(original.data.questions);
  expect((await fixture.db.query("select active_revision_id from quiz_editions where id=$1", [s.group])).rows[0].active_revision_id).toBe(s.id);
  expect((await saveDraft(saved.id, draft.version, JSON.stringify(draft.data))).success).toBe(true);
  expect(await publish(saved.id)).toEqual({ success: true });
  expect(await getPublishedRevisionPreview(s.id)).toEqual({ ...original, activeRevisionId: saved.id });
  expect(await startAttempt(fixture.client(), { editionId: s.group, filters: { family: ["conjugation"] } }, session)).toMatchObject({ questions: expect.any(Array) });
  const report = await exportConjugationCoverage(s.group); expect(report.paradigm).toBe("mixed"); expect(report.questionCount).toBe(14);
});
it("keeps exact numeric mixed sizes and rejects an incomplete imperative before shortening", async () => {
  const s = await setup(imperativeMixedQuiz());
  for (const size of [12,24,48] as const) {
    const a = await startAttempt(fixture.client(), { editionId: s.group, filters: { family: ["conjugation"] }, attemptSize: size, expectedCount: size }, session);
    expect(a.questions).toHaveLength(size);
    const blocks = Map.groupBy(a.questions, q => JSON.stringify([q.metadata?.verb,q.metadata?.tense,q.metadata?.polarity]));
    for (const block of blocks.values()) expect(block.length).toBe(block[0].metadata?.tense === "presente" ? 6 : block[0].metadata?.tense === "imperativo" ? 4 : 1);
  }
  const bad = imperativeMixedQuiz(); bad.questions.pop(); const d = await setup(bad, false);
  expect((await getDraftPreview(d.id)).warnings.length).toBeGreaterThan(0); expect((await publish(d.id)).success).toBe(false);
  await expect(startAttempt(fixture.client(), { editionId: d.group, filters: {} }, session)).rejects.toThrow();
});
it("preserves approved saved history and pinned answers after a new imperative correction", async () => {
  const s = await setup(imperativeQuiz(["andare"]));
  const learner = await fixture.identity("student"); client = fixture.client(); await client.auth.signInWithPassword(learner);
  const a = await startAttempt(client, { editionId: s.group, filters: { polarity: ["negative"] } }, session, learner.id);
  const input = { envelope: a.envelope, answers: a.questions.map(q => ({ questionId: q.id, answer: "risposta sintetica imperativa" })) };
  expect(await submitAttempt(input, session, undefined, (context,result) => persistAttempt(context,result))).toMatchObject({ total: 4, correct: 4, persistence: "saved" });
  const history = await getHistoryDetail(a.attemptId); expect(history?.result.percentage).toBe(100); expect(await getProgress()).toMatchObject({ attempts: 1, total: 4 });
  client = fixture.client(); await client.auth.signInWithPassword(admin);
  const correction = await createCorrection(s.id, {}); const draft = await getDraftPreview(correction.id);
  for (const q of draft.data.questions) if (q.type === "text-input") q.acceptedAnswers = ["risposta nuova"];
  expect((await saveDraft(correction.id,draft.version,JSON.stringify(draft.data))).success).toBe(true); expect(await publish(correction.id)).toEqual({ success: true });
  expect(await submitAttempt(input,session)).toMatchObject({ correct: 4, percentage: 100 });
  client = fixture.client(); await client.auth.signInWithPassword(learner); expect(await getHistoryDetail(a.attemptId)).toEqual(history);
  const other = await fixture.identity("student"); client = fixture.client(); await client.auth.signInWithPassword(other); expect(await getHistoryDetail(a.attemptId)).toBeNull();
  for (const status of ["pending","rejected","suspended"]) {
    await fixture.db.query("update profiles set approval_status=$1 where id=$2",[status,learner.id]);
    client = fixture.client(); await client.auth.signInWithPassword(learner);
    await expect(getHistoryDetail(a.attemptId)).rejects.toMatchObject({ status: 403 });
    expect(await submitAttempt(input,session,undefined,(c,r)=>persistAttempt(c,r))).toMatchObject({ correct: 4, persistence: "ineligible" });
    const guest = await startAttempt(fixture.client(),{editionId:s.group,filters:{}},newAnonymousSession()); expect(guest.questions).toHaveLength(8);
  }
  client = fixture.client(); await client.auth.signInWithPassword(admin);
});
it("SQL and TypeScript reject contradictory metadata and preserve the legacy guard, rows and permissions on upgrade", async () => {
  const migration = readFileSync("supabase/migrations/20261114000000_imperative_conjugations.sql","utf8");
  const old = readFileSync("supabase/migrations/20261106000000_impersonal_conjugations.sql","utf8");
  const cases = [
    {verb:"andare",tense:"imperativo",person:"Lei",polarity:"negative"},
    {verb:"andare",tense:"imperativo",person:"tu",polarity:"affirmative"},
    {verb:"andare",tense:"imperativo",person:"io",polarity:"affirmative"},
    {verb:"andare",tense:"imperativo",person:"loro",polarity:"negative"},
    {verb:"andare",tense:"imperativo",person:"lei",polarity:"affirmative"},
    {verb:"andare",tense:"imperativo",person:"tu"},
    {verb:"andare",tense:"imperativo",person:"tu",polarity:"both"},
    {verb:"andare",tense:"presente",person:"Lei"},
    {verb:"andare",tense:"gerundio",polarity:"negative"},
    {category:"articoli",polarity:"negative"},
    ...["potere","dovere","bastare","appartenere"].map(verb=>({verb,tense:"imperativo",person:"tu",polarity:"negative"})),
    {verb:"andare",tense:"gerundio"}, {verb:"fare",tense:"participio passato"}, {verb:"andare",tense:"presente",person:"io"},
  ];
  for (const metadata of cases) {
    const parsed = metadataSchemaV1.safeParse(metadata);
    const category = (await fixture.db.query("select private.question_primary_category($1::jsonb) category",[JSON.stringify(metadata)])).rows[0].category;
    expect(category !== null,JSON.stringify(metadata)).toBe(parsed.success);
  }
  const state = async () => ({
    questions: (await fixture.db.query("select md5(jsonb_agg(to_jsonb(q) order by revision_id,position)::text) hash from revision_questions q")).rows,
    keys: (await fixture.db.query("select md5(jsonb_agg(to_jsonb(q) order by revision_id,question_id)::text) hash from revision_answer_keys q")).rows,
    policies: (await fixture.db.query("select * from pg_policies order by schemaname,tablename,policyname")).rows,
    grants: (await fixture.db.query("select * from information_schema.role_table_grants where table_schema in ('public','private') order by 1,2,3,4,5,6,7")).rows,
    function: (await fixture.db.query("select proowner,proacl::text,prosecdef,proconfig from pg_proc where oid='private.question_primary_category(jsonb)'::regprocedure")).rows,
  });
  await fixture.db.query("begin");
  try {
    const before = await state(); await fixture.db.query(old);
    expect((await fixture.db.query("select private.question_primary_category($1::jsonb) category",[JSON.stringify(cases[0])])).rows[0].category).toBeNull();
    await fixture.db.query(migration); expect(await state()).toEqual(before);
    const constraint = (await fixture.db.query("select pg_get_constraintdef(oid) definition from pg_constraint where conname='revision_questions_metadata_check'")).rows[0].definition;
    await fixture.db.query(`create temporary table imperative_metadata_probe(metadata jsonb ${constraint})`);
    for (const metadata of [cases[0],cases[1]]) await fixture.db.query("insert into imperative_metadata_probe values($1)",[metadata]);
    for (const metadata of [{...cases[0],polarity:null},{...cases[0],polarity:"both"},{...cases[0],unknown:1}]) {
      await fixture.db.query("savepoint invalid_metadata");
      await expect(fixture.db.query("insert into imperative_metadata_probe values($1)",[metadata])).rejects.toMatchObject({code:"23514"});
      await fixture.db.query("rollback to savepoint invalid_metadata");
    }
  } finally { await fixture.db.query("rollback"); }
});
