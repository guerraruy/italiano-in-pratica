import { CONJUGATION_PERSONS } from "./metadata";

// Exact contract labels. Unknown labels retain the legacy personal paradigm.
const IMPERSONAL_FORMS = new Set(["gerundio", "participio passato"]);
export function conjugationParadigm(tense: string) {
  return IMPERSONAL_FORMS.has(tense)
    ? { id: "impersonal-single-form" as const, persons: [], requiredCount: 1 }
    : { id: "personal-six-person" as const, persons: CONJUGATION_PERSONS, requiredCount: 6 };
}
