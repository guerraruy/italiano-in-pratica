/** Deliberately no accent removal, apostrophe substitution or fuzzy matching. */
export function normalizeAnswer(answer: string): string {
  return answer.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("it-IT");
}
