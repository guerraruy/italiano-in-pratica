import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openConjugationFixture } from "@/tests/fixtures/conjugation-database";
import { mixedConjugationQuiz } from "@/tests/fixtures/impersonal";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { persistAttempt } from "@/lib/attempts/persistence";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
let fixture: Awaited<ReturnType<typeof openConjugationFixture>>;
const session = newAnonymousSession();
const filters = { family: ["conjugation"], verb: ["andare", "essere", "avere", "fare"], tense: ["presente", "gerundio", "participio passato", "futuro semplice", "congiuntivo presente"] };
beforeAll(async () => { fixture = await openConjugationFixture(undefined, mixedConjugationQuiz(filters.verb)); });
afterAll(async () => { if (fixture) { await fixture.db.query("delete from public.attempts where edition_id=$1", [fixture.editionId]); await fixture.close(); } });
it.each([12,24,48,"all"] as const)("trusted exact %s, signed size, complete coverage, pinned grading and retry", async attemptSize => {
  const input = { editionId: fixture.editionId, filters, attemptSize, expectedCount: attemptSize === "all" ? 80 : attemptSize };
  const a = await startAttempt(fixture.client(), input, session);
  expect(a.questions).toHaveLength(input.expectedCount);
  const ctx = verifyAttempt(a.envelope, session); expect(ctx.attemptSize).toBe(attemptSize);
  expect(ctx.items.map(i => i.questionId)).toEqual(a.questions.map(q => q.id));
  expect(new Set(ctx.items.map(i => i.questionId)).size).toBe(input.expectedCount);
  for (const q of a.questions) {
    expect(filters.verb).toContain(q.metadata!.verb); expect(filters.tense).toContain(q.metadata!.tense);
    const pair = a.questions.filter(item => item.metadata!.verb === q.metadata!.verb && item.metadata!.tense === q.metadata!.tense);
    if (q.metadata!.person) expect(pair.map(item => item.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
    else expect(pair).toHaveLength(1);
  }
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|explanation|correctOptionId|risposta sintetica/);
  const answers = a.questions.map(q => ({ questionId: q.id, answer: q.metadata!.person ? "risposta sintetica" : "risposta sintetica impersonale" }));
  const result = await submitAttempt({ envelope: a.envelope, answers }, session);
  expect(result).toMatchObject({ total: input.expectedCount, correct: input.expectedCount, percentage: 100 });
  expect(result.items.every(i => i.explanation && i.correctAnswers.length)).toBe(true);
  const retry = await startAttempt(fixture.client(), { ...input, previousEnvelope: a.envelope }, session);
  expect(retry.questions).toHaveLength(input.expectedCount); expect(retry.filters).toEqual(a.filters);
  expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.questions.map(q => q.id)).not.toEqual(a.questions.map(q => q.id));
  await expect(startAttempt(fixture.client(), { ...input, attemptSize: attemptSize === 12 ? 24 : 12, previousEnvelope: a.envelope }, session)).rejects.toThrow();
  const [payload, signature] = a.envelope.split(".");
  const forged = JSON.parse(Buffer.from(payload, "base64url").toString()); forged.attemptSize = 12;
  if (attemptSize !== 12) expect(() => verifyAttempt(`${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${signature}`, session)).toThrow();
  await expect(submitAttempt({ envelope: a.envelope, answers, score: 100 }, session)).rejects.toThrow();
});
it.each([0,1,6,18,13,25,49,1000,-12,"12",null,{},[]])("rejects invalid size %j", async attemptSize => {
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters, attemptSize }, session)).rejects.toThrow();
});
it("rejects impossible sizes, forged IDs/counts and inappropriate families", async () => {
  for (const extra of [{ expectedCount: 13 }, { expectedCount: 0 }, { questionIds: ["forged"] }, { questionCount: 12 }]) {
    await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters, attemptSize: 12, ...extra }, session)).rejects.toThrow();
  }
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { verb: ["andare"], tense: ["presente"] }, attemptSize: 12 }, session)).rejects.toThrow();
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { family: ["pronouns"] }, attemptSize: "all" }, session)).rejects.toThrow();
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { ...filters, verb: [] }, attemptSize: 12 }, session)).rejects.toThrow();
});
it("keeps legacy all starts and retries unchanged", async () => {
  const a = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters }, session);
  expect(a.questions).toHaveLength(80); expect(verifyAttempt(a.envelope, session).attemptSize).toBeUndefined();
  const b = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters, previousEnvelope: a.envelope }, session);
  expect(b.questions).toHaveLength(80);
});
it("saves shorter attempts and reads exact original history without changing the scorer or storage contract", async () => {
  const learner = await fixture.identity("student"); const client = fixture.client();
  expect((await client.auth.signInWithPassword(learner)).error).toBeNull();
  const a = await startAttempt(client, { editionId: fixture.editionId, filters, attemptSize: 12 }, session, learner.id);
  const result = await submitAttempt({ envelope: a.envelope, answers: a.questions.map(q => ({ questionId: q.id, answer: q.metadata!.person ? "risposta sintetica" : "risposta sintetica impersonale" })) }, session, undefined,
    (context, graded) => persistAttempt(context, graded, async () => client));
  expect(result.persistence).toBe("saved");
  const { data, error } = await client.rpc("get_my_attempt", { target_id: a.attemptId }); expect(error).toBeNull();
  expect(data).toMatchObject({ item_count: 12, correct_count: 12 });
  expect((await fixture.db.query("select revision_id,item_count,correct_count from public.attempts where id=$1", [a.attemptId])).rows).toEqual([{ revision_id: fixture.revisionId, item_count: 12, correct_count: 12 }]);
  expect(data.items.map((i: { id: string }) => i.id)).toEqual(a.questions.map(q => q.id));
  expect(data.items.every((i: { correct: boolean }) => i.correct)).toBe(true);
});
