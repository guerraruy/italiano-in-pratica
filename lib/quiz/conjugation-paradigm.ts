import { CONJUGATION_PERSONS, IMPERATIVE_PERSONS, IMPERATIVE_POLARITIES, type QuestionMetadata } from "./metadata";

const IMPERSONAL_FORMS = new Set(["gerundio", "participio passato"]);
const NO_IMPERATIVE = new Set(["potere", "dovere", "bastare", "appartenere"]);
export function supportsConjugation(verb: string, tense: string) {
  return tense !== "imperativo" || !NO_IMPERATIVE.has(verb.toLocaleLowerCase("it-IT"));
}
// Exact contract labels. Unknown labels retain the legacy personal paradigm.
export function conjugationParadigm(tense: string) {
  if (tense === "imperativo") return { id: "imperative-four-person" as const, persons: IMPERATIVE_PERSONS, requiredCount: 4 };
  return IMPERSONAL_FORMS.has(tense)
    ? { id: "impersonal-single-form" as const, persons: [], requiredCount: 1 }
    : { id: "personal-six-person" as const, persons: CONJUGATION_PERSONS, requiredCount: 6 };
}
export function conjugationPolarities(tense: string, selected?: readonly string[]) {
  return tense === "imperativo" ? IMPERATIVE_POLARITIES.filter(p => selected === undefined || selected.includes(p)) : [undefined];
}
export const conjugationKey = (verb: string, tense: string, polarity?: QuestionMetadata["polarity"]) =>
  JSON.stringify(polarity === undefined ? [verb, tense] : [verb, tense, polarity]);
