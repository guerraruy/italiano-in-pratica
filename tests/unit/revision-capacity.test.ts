import { Buffer } from "node:buffer";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { issueAttempt, verifyAttempt } from "@/lib/attempts/envelope";
import { attemptMessages } from "@/lib/attempts/errors";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { splitQuestionData, validateQuizJson, validateRevisionJson, type QuizImportV1 } from "@/lib/validation/import-schema";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { mixedConjugationQuiz } from "@/tests/fixtures/impersonal";

const bytes = 2 * 1024 * 1024;
const editionId = "30000000-0000-4000-8000-000000000001";
const revisionId = "40000000-0000-4000-8000-000000000001";
const session = "a".repeat(64);
const raw = (data: QuizImportV1) => JSON.stringify(data);

// Controlled alternatives preserve six-person coverage even at non-multiple-of-six limits.
function pool(count: number, prefix = "base"): QuizImportV1 {
  const data = multiConjugationQuiz(["andare"], ["presente"], 1);
  data.questions = Array.from({ length: count }, (_, i) => ({
    ...data.questions[i % 6], id: `${prefix}-${i}`,
  }));
  return data;
}
function exactBytes(data: QuizImportV1, target: number) {
  const copy = structuredClone(data);
  copy.quiz.description = "è漢🙂";
  const remaining = target - Buffer.byteLength(raw(copy));
  expect(remaining).toBeGreaterThanOrEqual(0);
  copy.quiz.description += "x".repeat(remaining);
  const json = raw(copy);
  expect(Buffer.byteLength(json)).toBe(target);
  expect(json.length).toBeLessThan(target);
  return json;
}

it.each([4560, 5176, 6000])("validates and publishes a complete %i-question revision", count => {
  const json = raw(pool(count));
  expect(Buffer.byteLength(json)).toBeLessThan(bytes);
  for (const mode of ["draft", "publish"] as const) {
    const result = validateRevisionJson(json, { mode });
    expect(result.success).toBe(true);
    if (result.success) { expect(result.data.questions).toHaveLength(count); expect(result.warnings).toEqual([]); }
  }
});
it.each(["draft", "publish"] as const)("rejects revision question 6001 in %s mode", mode => {
  expect(validateRevisionJson(raw(pool(6001)), { mode })).toMatchObject({
    success: false, errors: [expect.objectContaining({ path: "questions" })],
  });
});
it.each(["draft", "publish"] as const)("retains upload 5000/5001 boundary in %s mode", mode => {
  expect(validateQuizJson(raw(pool(5000)), { mode }).success).toBe(true);
  expect(validateQuizJson(raw(pool(5001)), { mode })).toMatchObject({ success: false, errors: [expect.objectContaining({ path: "questions" })] });
});
it.each([validateQuizJson, validateRevisionJson])("enforces exact UTF-8 byte boundary independently of character count (%#)", validate => {
  for (const mode of ["draft", "publish"] as const) {
    expect(validate(exactBytes(pool(6), bytes), { mode }).success).toBe(true);
    expect(validate(exactBytes(pool(6), bytes + 1), { mode })).toMatchObject({ success: false, errors: [expect.objectContaining({ path: "$", message: expect.stringContaining("2097152") })] });
  }
});
it("merges sequentially through 4560 → 5176 → 6000, preserving IDs and rejecting collisions/6001", () => {
  const original = pool(4560);
  const before = raw(original);
  const first = mergeIncremental(original, raw(pool(616, "incoming")));
  expect(first).toMatchObject({ success: true, publishable: true, summary: { existing: 4560, incoming: 616, total: 5176 } });
  if (!first.success) return;
  expect(first.data.questions).toEqual([...original.questions, ...pool(616, "incoming").questions]);
  const second = mergeIncremental(first.data, raw(pool(824, "second")));
  expect(second).toMatchObject({ success: true, publishable: true, summary: { total: 6000 } });
  if (!second.success) return;
  expect(new Set(second.data.questions.map(q => q.id)).size).toBe(6000);
  expect(second.data.questions.slice(0, 5176)).toEqual(first.data.questions);
  const snapshot = raw(second.data);
  expect(mergeIncremental(second.data, raw(pool(1, "overflow")))).toMatchObject({ success: false, stage: "merge" });
  expect(mergeIncremental(first.data, raw(pool(6, "incoming")))).toMatchObject({ success: false, stage: "merge", errors: expect.arrayContaining([expect.objectContaining({ path: "questions[0].id", message: expect.stringContaining("incoming-0") })]) });
  expect(raw(second.data)).toBe(snapshot);
  expect(raw(original)).toBe(before);
});
it("retains publication coverage checks above the upload cap", () => {
  const incomplete = pool(5176);
  incomplete.questions = incomplete.questions.map(q => ({ ...q, metadata: { ...q.metadata, person: "io" } }));
  const draft = validateRevisionJson(raw(incomplete), { mode: "draft" });
  expect(draft).toMatchObject({ success: true, warnings: expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining("tu") })]) });
  expect(validateRevisionJson(raw(incomplete), { mode: "publish" }).success).toBe(false);
  const incoming = multiConjugationQuiz(["essere"], ["presente"], 1);
  incoming.questions = incoming.questions.slice(0, 1).map(q => ({ ...q, id: "incomplete-new-verb" }));
  expect(mergeIncremental(pool(5176), raw(incoming))).toMatchObject({ success: true, publishable: false });
});
it("applies capacity independently to separately selectable groups without changing group identity", () => {
  const first = pool(6000, "first");
  const second = pool(6000, "second");
  second.edition.number = 2;
  second.edition.title = "Secondo gruppo";
  for (const data of [first, second]) {
    const result = validateRevisionJson(raw(data), { mode: "publish" });
    expect(result.success).toBe(true);
    if (result.success) { expect(result.data.edition).toEqual(data.edition); expect(result.data.questions).toEqual(data.questions); }
  }
  expect(first.edition.number).toBe(1);
  expect(first.questions.every(q => q.id.startsWith("first-"))).toBe(true);
});

afterEach(() => vi.unstubAllEnvs());
function sign(questions: Parameters<typeof issueAttempt>[3]) {
  vi.stubEnv("ATTEMPT_SIGNING_SECRET", "b".repeat(64));
  return issueAttempt(editionId, revisionId, {}, questions, session, 1000);
}
it("issues/verifies 5000 items and rejects 5001 before parsing an envelope", () => {
  const questions = pool(5001).questions.map(q => splitQuestionData(q).publicQuestion);
  const issued = sign(questions.slice(0, 5000));
  expect(issued.context.items).toHaveLength(5000);
  expect(verifyAttempt(issued.envelope, session, 1001)).toEqual(issued.context);
  expect(() => sign(questions)).toThrow(expect.objectContaining({ status: 413, message: attemptMessages.capacity }));
});
it("keeps the uncompressed context limit at 2 MiB even for highly compressible IDs", () => {
  const seed = sign([{ id: "q", type: "text-input", prompt: "Rispondi." }]);
  const overhead = Buffer.byteLength(JSON.stringify(seed.context)) - 1;
  const id = "q".repeat(bytes - overhead);
  const issued = sign([{ id, type: "text-input", prompt: "Rispondi." }]);
  expect(Buffer.byteLength(JSON.stringify(issued.context))).toBe(bytes);
  expect(verifyAttempt(issued.envelope, session, 1001)).toEqual(issued.context);
  expect(() => sign([{ id: `${id}q`, type: "text-input", prompt: "Rispondi." }])).toThrow(expect.objectContaining({ status: 413 }));
});
it.each([12, 24, 48, "all"] as const)("keeps complete six/one sampling at size %s in a >5000 revision", attemptSize => {
  const data = mixedConjugationQuiz(Array.from({ length: 260 }, (_, i) => `verbo${i}`));
  expect(data.questions).toHaveLength(5200);
  expect(validateRevisionJson(raw(data), { mode: "publish" }).success).toBe(true);
  const picked = selectAttemptQuestions(data.questions, {}, data.edition.settings, { attemptSize, random: () => 0.3 });
  expect(picked).toHaveLength(attemptSize === "all" ? 5200 : attemptSize);
  expect(new Set(picked.map(q => q.id)).size).toBe(picked.length);
  const pairs = new Map<string, typeof picked>();
  for (const q of picked) { const key = JSON.stringify([q.metadata!.verb, q.metadata!.tense]); pairs.set(key, [...(pairs.get(key) ?? []), q]); }
  for (const group of pairs.values()) {
    if (group[0].metadata!.person === undefined) expect(group).toHaveLength(1);
    else expect(group.map(q => q.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
  }
  expect(JSON.stringify(picked)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  if (attemptSize === "all") expect(() => sign(picked)).toThrow(expect.objectContaining({ status: 413, message: attemptMessages.capacity }));
  else expect(verifyAttempt(sign(picked).envelope, session, 1001).items).toHaveLength(attemptSize);
});

it("keeps independent grammar revisions at the same capacity without changing upload or attempt limits", () => {
  const data = pool(6000);
  data.filters = [];
  data.edition.settings.questionSelection = "all-questions";
  data.questions = data.questions.map(q => ({ ...q, metadata: { category: "grammatica" } }));
  expect(validateRevisionJson(raw(data), { mode: "publish" }).success).toBe(true);
  expect(validateQuizJson(raw(data), { mode: "draft" }).success).toBe(false);
  for (const attemptSize of [12, 24, 48] as const) {
    const selected = selectAttemptQuestions(data.questions, {}, data.edition.settings, { attemptSize });
    expect(selected).toHaveLength(attemptSize);
    expect(new Set(selected.map(q => q.id)).size).toBe(attemptSize);
  }
  const all = selectAttemptQuestions(data.questions, {}, data.edition.settings, { attemptSize: "all" });
  expect(all).toHaveLength(6000);
  expect(() => sign(all)).toThrow(expect.objectContaining({ status: 413 }));
});
