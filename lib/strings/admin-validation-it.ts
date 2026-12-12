import type { CertificationStatus } from "@/lib/admin/scalable-import-model";
import { PRONOUN_SUBJECTS, PRONOUN_VARIANTS } from "@/lib/quiz/metadata";

export function validationMessage(item: CertificationStatus["errors"][number]) {
  if (item.field_path.startsWith("coverage.[")) {
    try {
      const [kind, [first, tense, polarity], slot] = JSON.parse(item.field_path.slice("coverage.".length));
      if (kind === "pronouns") return `${PRONOUN_SUBJECTS[first as keyof typeof PRONOUN_SUBJECTS] ?? first}: aggiungi una domanda per ${PRONOUN_VARIANTS[slot as keyof typeof PRONOUN_VARIANTS] ?? slot}.`;
      if (typeof first === "string" && typeof tense === "string" && typeof slot === "string") {
        const block = [first, tense, polarity === "affirmative" ? "affermativo" : polarity === "negative" ? "negativo" : null].filter(Boolean).join(" · ");
        return kind === "impersonal-single-form" ? `${block}: serve esattamente una domanda.` : `${block}: aggiungi una domanda per ${slot}.`;
      }
    } catch { /* Fall back to the stored field path for unrecognized report shapes. */ }
  }
  return `${item.field_path}: ${item.message}`;
}
