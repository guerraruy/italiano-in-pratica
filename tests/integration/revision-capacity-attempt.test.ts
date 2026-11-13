import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { mixedConjugationQuiz } from "@/tests/fixtures/impersonal";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { persistAttempt } from "@/lib/attempts/persistence";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { getHistoryDetail, listHistory } from "@/lib/history/queries";
import { validateRevisionJson } from "@/lib/validation/import-schema";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let learnerId: string;
const quizId = randomUUID(), editionId = randomUUID(), revisionId = randomUUID(), nextRevisionId = randomUUID();
const session = newAnonymousSession();
const data = mixedConjugationQuiz(Array.from({ length: 250 }, (_, i) => `verbo${i}`));
// 250 × (three six-person tenses + two single forms) = 5,000 slots.
// Alternatives enlarge storage without changing the number of attempt slots.
data.questions = data.questions.map(q => ({ ...q, prompt: "Coniuga.", acceptedAnswers: ["forma"], explanation: "Forma corretta." }));
data.questions.push(...data.questions.filter(q => q.metadata?.person !== undefined).slice(0, 1000).map(q => ({ ...q, id: `alt-${q.id}` })));
data.quiz.slug = `capacity-attempt-${quizId}`;

async function insertRevision(id: string, number: number, answer: string) {
  await fixture.db.query("insert into public.edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,$3,$4,$5,$6)",
    [id, editionId, number, `Gruppo sintetico ${number}`, data.edition.settings, JSON.stringify(data.filters)]);
  const json = JSON.stringify(data.questions);
  await fixture.db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
    select $1,q->>'id',(position-1)::int,q->>'type',q->>'prompt',q->'metadata'
    from jsonb_array_elements($2::jsonb) with ordinality as source(q,position)`, [id, json]);
  await fixture.db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation)
    select $1,q->>'id',q->>'type',array[$3::text],q->>'explanation' from jsonb_array_elements($2::jsonb) q`, [id, json, answer]);
  await fixture.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [id]);
}

beforeAll(async () => {
  expect(data.questions).toHaveLength(6000);
  expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThan(2 * 1024 * 1024);
  expect(validateRevisionJson(JSON.stringify(data), { mode: "publish" })).toMatchObject({ success: true, warnings: [] });
  fixture = await openAdminAuthFixture();
  const learner = await fixture.identity("student", "approved"); learnerId = learner.id;
  client = fixture.client();
  expect((await client.auth.signInWithPassword(learner)).error).toBeNull();
  await fixture.db.query("begin");
  try {
    await fixture.db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Coniugazioni sintetiche','conjugation')", [quizId, data.quiz.slug]);
    await fixture.db.query("insert into public.quiz_editions(id,quiz_id,number,display_name) values($1,$2,1,'Gruppo sintetico')", [editionId, quizId]);
    await insertRevision(revisionId, 1, "forma");
    await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revisionId, editionId]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); throw error; }
}, 60000);

afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin");
    // Remove owned attempts/answers first, then immutable synthetic content.
    await fixture.db.query("delete from public.attempt_answers where attempt_id in(select id from public.attempts where edition_id=$1)", [editionId]);
    await fixture.db.query("delete from public.attempts where edition_id=$1", [editionId]);
    await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from public.${table} where revision_id=any($1::uuid[])`, [[revisionId, nextRevisionId]]);
    await fixture.db.query("delete from public.edition_revisions where edition_id=$1", [editionId]);
    await fixture.db.query("delete from public.quiz_editions where id=$1", [editionId]);
    await fixture.db.query("delete from public.quizzes where id=$1", [quizId]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); throw error; }
  finally { await fixture.close(); }
}, 60000);

it.each([12, 24, 48] as const)("starts %i questions from all 6000 stored rows", async attemptSize => {
  const attempt = await startAttempt(client, { editionId, filters: {}, attemptSize, expectedCount: attemptSize }, session, learnerId);
  expect(attempt.questions).toHaveLength(attemptSize);
  expect(new Set(attempt.questions.map(q => q.id)).size).toBe(attemptSize);
  expect(verifyAttempt(attempt.envelope, session)).toMatchObject({ learnerId, revisionId, attemptSize });
}, 60000);

it("keeps one-verb All at 20 complete slots despite stored alternatives", async () => {
  const attempt = await startAttempt(client, { editionId, filters: { verb: ["verbo0"] }, attemptSize: "all", expectedCount: 20 }, session, learnerId);
  expect(attempt.questions).toHaveLength(20);
  expect(attempt.questions.every(q => q.metadata?.verb === "verbo0")).toBe(true);
  for (const tense of data.filters[1].values) {
    const group = attempt.questions.filter(q => q.metadata?.tense === tense);
    expect(group).toHaveLength(["gerundio", "participio passato"].includes(tense) ? 1 : 6);
    if (group.length === 6) expect(new Set(group.map(q => q.metadata?.person)).size).toBe(6);
  }
}, 60000);

// These cases form one ordered lifecycle, with a separate deadline per phase.
// Never log payloads, credentials, identities, question IDs or learner responses.
async function timed<T>(label: string, operation: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try { return await operation(); }
  finally { console.info(`[revision-capacity] ${label}: ${Math.round(performance.now() - started)} ms`); }
}

describe("maximum attempt lifecycle", { concurrent: false }, () => {
  const input = { editionId, filters: {}, attemptSize: "all" as const, expectedCount: 5000 };
  let first: Awaited<ReturnType<typeof startAttempt>>;
  let second: Awaited<ReturnType<typeof startAttempt>>;
  let original: Awaited<ReturnType<typeof getHistoryDetail>>;
  let detail: Awaited<ReturnType<typeof getHistoryDetail>>;
  const persist: Parameters<typeof submitAttempt>[3] = (ctx, result) => timed("attempt persistence", () => persistAttempt(ctx, result, async () => client));

  it("starts, grades and persists a complete 5000-item attempt", async () => {
    first = await timed("complete start", () => startAttempt(client, input, session, learnerId));
    expect(first.questions).toHaveLength(5000);
    const context = verifyAttempt(first.envelope, session);
    expect(context).toMatchObject({ learnerId, revisionId, filters: {}, attemptSize: "all" });
    expect(new Set(context.items.map(q => q.questionId)).size).toBe(5000);
    expect(context.items.map(q => q.questionId)).toEqual(first.questions.map(q => q.id));
    expect(Buffer.byteLength(JSON.stringify({ ...input, previousEnvelope: first.envelope }))).toBeLessThanOrEqual(64 * 1024);
    expect(JSON.stringify(first)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|Forma corretta/);
    const complete = await timed("complete grade and persist", () => submitAttempt({ envelope: first.envelope, answers: first.questions.map(q => ({ questionId: q.id, answer: "forma" })) }, session, undefined, persist));
    expect(complete).toMatchObject({ total: 5000, attempted: 5000, correct: 5000, percentage: 100, persistence: "saved" });
    expect(complete.items).toHaveLength(5000);
    expect(complete.items.every(q => q.correct && q.correctAnswers[0] === "forma" && q.explanation === "Forma corretta.")).toBe(true);
  }, 60000);

  it("reads all 5000 complete historical items in their signed order", async () => {
    expect(first).toBeDefined();
    original = await timed("complete history detail", () => getHistoryDetail(first.attemptId));
    expect(original).not.toBeNull();
    expect(original?.result).toMatchObject({ total: 5000, attempted: 5000, correct: 5000, percentage: 100 });
    expect(original?.questions.map(q => q.id)).toEqual(first.questions.map(q => q.id));
  }, 60000);

  it("starts, grades and persists a 5000-item attempt with 2500 blanks", async () => {
    second = await timed("incomplete start", () => startAttempt(client, input, session, learnerId));
    const incomplete = await timed("incomplete grade and persist", () => submitAttempt({ envelope: second.envelope, answers: second.questions.map((q, i) => ({ questionId: q.id, answer: i % 2 ? "" : "forma" })) }, session, undefined, persist));
    expect(incomplete).toMatchObject({ total: 5000, attempted: 2500, correct: 2500, percentage: 50, persistence: "saved" });
  }, 60000);

  it("reads every blank and answer in the incomplete 5000-item history", async () => {
    expect(second).toBeDefined();
    detail = await timed("incomplete history detail", () => getHistoryDetail(second.attemptId));
    expect(detail).not.toBeNull();
    expect(detail?.result).toMatchObject({ total: 5000, attempted: 2500, correct: 2500, percentage: 50 });
    expect(detail?.result.items).toHaveLength(5000);
    expect(detail?.result.items.filter(q => q.answer === "" && !q.correct)).toHaveLength(2500);
    expect(detail?.questions.map(q => q.id)).toEqual(second.questions.map(q => q.id));
  }, 60000);

  it("retains both full stored answer sets and lists both grades", async () => {
    expect(first).toBeDefined(); expect(second).toBeDefined();
    const stored = await timed("stored answer counts", () => fixture.db.query(`select a.id,a.revision_id,a.item_count,a.correct_count,count(r.*)::int answers,
      count(*) filter(where r.response='')::int blanks from public.attempts a join public.attempt_answers r on r.attempt_id=a.id
      where a.edition_id=$1 group by a.id order by a.correct_count desc`, [editionId]));
    expect(stored.rows).toEqual([
      { id: first.attemptId, revision_id: revisionId, item_count: 5000, correct_count: 5000, answers: 5000, blanks: 0 },
      { id: second.attemptId, revision_id: revisionId, item_count: 5000, correct_count: 2500, answers: 5000, blanks: 2500 },
    ]);
    expect((await timed("history list", () => listHistory())).rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.attemptId, item_count: 5000, correct_count: 5000 }),
      expect.objectContaining({ id: second.attemptId, item_count: 5000, correct_count: 2500 }),
    ]));
  }, 60000);

  it("publishes a new revision and retries 5000 shuffled slots with the same filters", async () => {
    expect(second).toBeDefined();
    await timed("replacement revision publication", async () => {
      await fixture.db.query("begin");
      try {
        await insertRevision(nextRevisionId, 2, "nuova forma");
        await fixture.db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [nextRevisionId, editionId]);
        await fixture.db.query("commit");
      } catch (error) { await fixture.db.query("rollback"); throw error; }
    });
    const retry = await timed("new revision retry", () => startAttempt(client, { ...input, previousEnvelope: second.envelope }, session, learnerId));
    expect(retry.questions).toHaveLength(5000);
    expect(retry.attemptId).not.toBe(second.attemptId);
    expect(retry.questions.map(q => q.id)).not.toEqual(second.questions.map(q => q.id));
    expect(verifyAttempt(retry.envelope, session)).toMatchObject({ revisionId: nextRevisionId, learnerId, filters: {}, attemptSize: "all" });
    expect(Buffer.byteLength(JSON.stringify({ ...input, previousEnvelope: retry.envelope }))).toBeLessThanOrEqual(64 * 1024);
  }, 60000);

  it("preserves both original histories after the active revision changes", async () => {
    expect(original).toBeDefined(); expect(detail).toBeDefined();
    expect(await timed("pinned complete history", () => getHistoryDetail(first.attemptId))).toEqual(original);
    expect(await timed("pinned incomplete history", () => getHistoryDetail(second.attemptId))).toEqual(detail);
  }, 60000);

  it("grades an old 5000-item envelope against its original answer keys", async () => {
    expect(first).toBeDefined();
    // An outstanding old envelope must still grade against its signed revision.
    const oldResult = await timed("old revision grading", () => submitAttempt({ envelope: first.envelope, answers: first.questions.map(q => ({ questionId: q.id, answer: "forma" })) }, session));
    expect(oldResult).toMatchObject({ correct: 5000, total: 5000, percentage: 100 });
  }, 60000);
});
