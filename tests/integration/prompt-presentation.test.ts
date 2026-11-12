import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openIndependentFixture } from "@/tests/fixtures/independent-database";
import { promptPresentationQuiz } from "@/tests/fixtures/prompt-presentation";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";
import { validateQuizJson } from "@/lib/validation/import-schema";

let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
beforeAll(async () => { fixture = await openIndependentFixture(promptPresentationQuiz()); });
afterAll(async () => { if (fixture) await fixture.close(); });
it("preserves published prompt bytes, signed selection and server grading through display parsing", async () => {
  expect(validateQuizJson(JSON.stringify(fixture.data), { mode: "publish" }).success).toBe(true);
  const session = newAnonymousSession();
  const attempt = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { family: ["grammar"], category: ["preposizioni"] } }, session);
  const context = verifyAttempt(attempt.envelope, session);
  expect(context.revisionId).toBe(fixture.revisionId);
  expect(attempt.questions).toHaveLength(5);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  for (const question of attempt.questions) {
    expect(question.prompt).toBe(fixture.data.questions.find(q => q.id === question.id)!.prompt);
    const { main, note } = splitQuestionPrompt(question.prompt);
    expect(note === null ? main : `${main}\nNota: ${note}`).toBe(question.prompt);
  }
  const answers = attempt.questions.map(q => {
    const original = fixture.data.questions.find(item => item.id === q.id)!;
    return { questionId: q.id, answer: original.type === "multiple-choice" ? original.correctOptionId : `  ${original.acceptedAnswers[0].toLocaleUpperCase("it-IT")}  ` };
  });
  const grade = await submitAttempt({ envelope: attempt.envelope, answers }, session);
  expect(grade).toMatchObject({ total: 5, correct: 5, percentage: 100 });
  expect(verifyAttempt(attempt.envelope, session)).toEqual(context);
  const rows = (await fixture.db.query("select question_id,prompt from revision_questions where revision_id=$1", [fixture.revisionId])).rows;
  for (const row of rows) expect(row.prompt).toBe(fixture.data.questions.find(q => q.id === row.question_id)!.prompt);
});
