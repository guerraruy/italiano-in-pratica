import "server-only";
import { quizSchemaV1, DEFAULT_IMPORT_LIMITS, type ImportValidationResult, type ValidationIssue } from "./import-schema";
import { getConjugationCoverage } from "@/lib/quiz/conjugation-coverage";

/** Exact v1 structural validation; bounded warnings, never Cartesian certification. */
export function validateIncrementalBatch(raw: string): ImportValidationResult {
  const fail = (message: string): ImportValidationResult => ({ success: false, errors: [{ path: "$", message }], warnings: [] });
  if (Buffer.byteLength(raw, "utf8") > DEFAULT_IMPORT_LIMITS.maxBytes) return fail("Il file supera 2 MiB. Dividi il JSON in lotti più piccoli.");
  let input;
  try { input = JSON.parse(raw); } catch { return fail("JSON non valido. Controlla virgolette, virgole e parentesi."); }
  const parsed = quizSchemaV1.safeParse(input, { error: () => "Campo non valido o non supportato: verifica la guida JSON." });
  const path = (parts: readonly PropertyKey[]) => parts.reduce<string>((s, p) => typeof p === "number" ? `${s}[${p}]` : `${s}${s ? "." : ""}${String(p)}`, "") || "$";
  if (!parsed.success) return { success: false, errors: parsed.error.issues.slice(0, 100).flatMap(i => i.code === "unrecognized_keys"
    ? i.keys.map(k => ({ path: path([...i.path, k]), message: i.message })) : [{ path: path(i.path), message: i.message }]).slice(0, 100), warnings: [] };
  const warnings: ValidationIssue[] = [{ path: "questions", message: "Il lotto è strutturalmente valido. Controlla la copertura della bozza: il trasferimento non certifica la pubblicazione." }];
  // Observed blocks only: absent advertised products are paged by the database.
  for (const block of getConjugationCoverage({ questions: parsed.data.questions, filters: [] }).combinations) {
    if (!block.complete && warnings.length < 100) warnings.push({ path: path(block.path), message: `Combinazione da completare: ${block.verb} / ${block.tense}${block.polarity ? ` / ${block.polarity === "affirmative" ? "Affermativo" : "Negativo"}` : ""}.` });
  }
  if (!parsed.data.edition.settings.shuffleQuestions) warnings.push({ path: "edition.settings.shuffleQuestions", message: "La pubblicazione richiede il mescolamento delle domande." });
  return { success: true, data: parsed.data, warnings: warnings.slice(0, 100) };
}
