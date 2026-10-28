import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";

export const resultsAttempt: PublicAttempt = {
  envelope: "signed-original", attemptId: "first", edition: { id: "edition", number: 2, title: "Versione 2" },
  revisionId: "revision", filters: { verb: ["andare"] }, createdAt: 1, expiresAt: 9999999999,
  questions: [
    { id: "choice", type: "multiple-choice", prompt: "Vedo Luca e … saluto.", options: [{ id: "option-a", text: "lo" }, { id: "option-b", text: "gli" }] },
    { id: "text", type: "text-input", prompt: "Io … a casa." },
  ],
};
export const resultsResponse: AttemptResult = {
  total: 2, attempted: 2, correct: 1, percentage: 50,
  items: [
    { questionId: "choice", type: "multiple-choice", answer: "option-b", correctAnswers: ["option-a"], correct: false, explanation: "Il complemento oggetto richiede «lo»." },
    { questionId: "text", type: "text-input", answer: "  Sono andata  ", correctAnswers: ["sono andato", "sono andata"], correct: true },
  ],
};
