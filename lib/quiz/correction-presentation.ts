import { normalizeAnswer } from "@/lib/quiz/normalization";

/** Choose display text only; the trusted result remains the sole grading authority. */
export function correctionAnswers(answers: readonly string[], submitted: string, correct: boolean) {
  const match = correct ? answers.findIndex(answer => normalizeAnswer(answer) === normalizeAnswer(submitted)) : -1;
  const index = match >= 0 ? match : 0;
  return { primary: answers[index], alternatives: answers.filter((_, position) => position !== index) };
}

/** A literal display projection, never a grader or a stored-text transform. */
export function correctionBlank(main: string, answers: readonly string[]): { before: string; after: string } | null {
  if (!answers.length || answers.some(answer => !answer.trim() || /[\n\r_…→]|\.{3}|[.!?]/u.test(answer))) return null;
  const markers = [...main.matchAll(/_+|…|\.{3,}/gu)];
  if (markers.length !== 1) return null;
  const marker = markers[0];
  if (marker[0] !== "___" && marker[0] !== "…") return null;
  const before = main.slice(0, marker.index);
  const after = main.slice(marker.index + marker[0].length);
  if (!(before + after).trim() || after.includes("→")) return null;
  // An ellipsis is only a blank in the existing between-words convention.
  if (marker[0] === "…" && (!/\p{L}\s+$/u.test(before) || !/^\s+\p{L}/u.test(after))) return null;
  if (before && !/[\s'’→]$/u.test(before)) return null;
  const adjoiningWord = /^\p{L}/u.test(after) && answers.every(answer => /['’]$/u.test(answer));
  if (after && !/^[\s'’,.!?;:]/u.test(after) && !adjoiningWord) return null;
  const prefix = before.match(/(?:^|[\s(])(\p{L}+['’])$/u)?.[1];
  if (answers.some(answer =>
    (/['’]$/u.test(before) && /^['’]/u.test(answer)) ||
    (/^['’]/u.test(after) && /['’]$/u.test(answer)) ||
    // Fold apostrophe typography only to reject duplicated context, never to grade.
    (prefix && normalizeAnswer(answer).replace(/’/gu, "'").startsWith(normalizeAnswer(prefix).replace(/’/gu, "'"))))) return null;
  return { before, after };
}
