import "server-only";

import type { ProtectedAnswer } from "@/lib/validation/import-schema";
import { normalizeAnswer } from "./normalization";

export type LearnerAnswer = { questionId: string; answer: string };

/** The key must come from trusted storage for the attempt's exact revision.
 * Missing/blank answers score incorrect; completed-submission validation belongs
 * to the future handler. Option IDs are exact, case-sensitive identifiers.
 */
export function scoreAnswer(key: ProtectedAnswer, answer: string | undefined): boolean {
  if (answer === undefined || normalizeAnswer(answer) === "") return false;
  return key.type === "multiple-choice"
    ? answer === key.correctOptionId
    : key.acceptedAnswers.some((accepted) => normalizeAnswer(accepted) === normalizeAnswer(answer));
}

export function scoreQuiz(keys: readonly ProtectedAnswer[], answers: readonly LearnerAnswer[]) {
  if (keys.length === 0) throw new Error("Non è possibile valutare un test senza domande.");
  const keyIds = new Set(keys.map((key) => key.questionId));
  if (keyIds.size !== keys.length) throw new Error("Il test contiene identificatori di domanda duplicati.");
  const responses = new Map<string, string>();
  for (const response of answers) {
    if (!keyIds.has(response.questionId) || responses.has(response.questionId)) {
      throw new Error("Le risposte contengono una domanda estranea al test o duplicata.");
    }
    responses.set(response.questionId, response.answer);
  }
  const items = keys.map((key) => ({
    questionId: key.questionId,
    correct: scoreAnswer(key, responses.get(key.questionId)),
  }));
  const correct = items.filter((item) => item.correct).length;
  const attempted = [...responses.values()].filter((answer) => normalizeAnswer(answer) !== "").length;
  return { items, total: keys.length, attempted, correct, percentage: correct / keys.length * 100 };
}
