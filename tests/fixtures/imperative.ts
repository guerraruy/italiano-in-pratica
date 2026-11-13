import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { IMPERATIVE_PERSONS, IMPERATIVE_POLARITIES } from "@/lib/quiz/metadata";
import { multiConjugationQuiz } from "./conjugation-multi";
import { impersonalQuiz } from "./impersonal";

/** Synthetic answers only. No everyday educational data. */
export function imperativeQuiz(verbs = ["andare", "essere", "fare"]): QuizImportV1 {
  const base = multiConjugationQuiz(verbs, ["imperativo"], 1);
  return { ...base, filters: [...base.filters, { key: "polarity", label: "Forma dell’imperativo", values: [...IMPERATIVE_POLARITIES] }],
    questions: verbs.flatMap((verb, v) => IMPERATIVE_POLARITIES.flatMap(polarity => IMPERATIVE_PERSONS.map(person => ({
      id: `imperative-${v}-${polarity}-${person}`, type: "text-input" as const,
      prompt: `Scrivi l’imperativo ${polarity === "affirmative" ? "affermativo" : "negativo"} di «${verb}» per «${person}».`,
      metadata: { verb, tense: "imperativo", person, polarity }, acceptedAnswers: ["risposta sintetica imperativa"], explanation: "Spiegazione imperativa protetta.",
    })))) };
}
export function imperativeMixedQuiz(verbs = ["andare", "essere", "fare"]): QuizImportV1 {
  const imperative = imperativeQuiz(verbs), personal = multiConjugationQuiz(verbs, ["presente"], 1), impersonal = impersonalQuiz(verbs);
  return { ...imperative, filters: imperative.filters.map(f => f.key === "tense" ? { ...f, values: ["presente", "gerundio", "participio passato", "imperativo"] } : f),
    questions: [...personal.questions, ...impersonal.questions, ...imperative.questions] };
}
