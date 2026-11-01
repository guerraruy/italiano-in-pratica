import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openConjugationFixture } from "@/tests/fixtures/conjugation-database";
import { startAttempt } from "@/lib/attempts/start";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { validateQuizJson } from "@/lib/validation/import-schema";
let fixture: Awaited<ReturnType<typeof openConjugationFixture>>;
const session = newAnonymousSession();
beforeAll(async () => { fixture = await openConjugationFixture(); expect(validateQuizJson(JSON.stringify(fixture.data), { mode: "publish" }).success).toBe(true); });
afterAll(async () => { if (fixture) await fixture.close(); });
it.each([[1, 1, 6], [2, 1, 12], [1, 2, 12], [2, 2, 24], [3, 2, 36], [5, 3, 90]])("trusted start pins %i × %i combinations and %i personal questions", async (v, t, count) => {
  const filters = { family: ["conjugation"], verb: fixture.data.filters[0].values.slice(0, v), tense: fixture.data.filters[1].values.slice(0, t) };
  const first = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters }, session);
  expect(first.questions).toHaveLength(count);
  for (const verb of filters.verb) for (const tense of filters.tense) expect(first.questions.filter(q => q.metadata!.verb === verb && q.metadata!.tense === tense).map(q => q.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
  const context = verifyAttempt(first.envelope, session);
  expect(context.revisionId).toBe(fixture.revisionId); expect(context.filters).toEqual(filters);
  expect(context.items.map(i => i.questionId)).toEqual(first.questions.map(q => q.id));
  expect(JSON.stringify(first)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|Spiegazione sintetica/);
  const retry = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters, previousEnvelope: first.envelope }, session);
  expect(retry.attemptId).not.toBe(first.attemptId); expect(retry.questions.map(q => q.id)).not.toEqual(first.questions.map(q => q.id));
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { ...filters, tense: [] }, previousEnvelope: first.envelope }, session)).rejects.toThrow();
});
it.each([{ verb: [] }, { tense: [] }, { verb: ["forged"] }, { tense: ["forged"] }, { verb: ["andare", "andare"] }, { untrusted: ["andare"] }, { family: ["conjugation"], person: ["io"] }])("rejects forged/empty selections %j", async filters => {
  await expect(startAttempt(fixture.client(), { editionId: fixture.editionId, filters }, session)).rejects.toThrow();
});

it.each(["pair", "person"] as const)("rejects owner-created broken fixture missing a %s instead of silently narrowing the attempt", async missing => {
  const broken = await openConjugationFixture(missing);
  try {
    await expect(startAttempt(broken.client(), { editionId: broken.editionId,
      filters: { family: ["conjugation"], verb: ["andare", "essere"], tense: ["presente", "imperfetto"] } }, session)).rejects.toThrow();
  } finally { await broken.close(); }
});
