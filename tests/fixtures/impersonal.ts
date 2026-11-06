import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { multiConjugationQuiz } from "./conjugation-multi";

/** Synthetic contract fixtures only; never everyday educational content. */
export function impersonalQuiz(verbs = ["andare"], forms = ["gerundio", "participio passato"]): QuizImportV1 {
  const base = multiConjugationQuiz(verbs, forms, 1);
  return { ...base, questions: verbs.flatMap((verb, v) => forms.map((tense, t) => ({
    id: `imp-v${v}-t${t}`, type: "text-input" as const,
    prompt: `Scrivi il ${tense} del verbo «${verb}»${tense === "participio passato" ? " nella forma maschile singolare" : ""}.`,
    metadata: { verb, tense }, acceptedAnswers: ["risposta sintetica impersonale"],
    explanation: "Spiegazione impersonale sintetica protetta.",
  }))) };
}
export function mixedConjugationQuiz(verbs = ["andare", "essere"]): QuizImportV1 {
  const personal = multiConjugationQuiz(verbs, ["presente", "futuro semplice", "congiuntivo presente"], 1);
  const impersonal = impersonalQuiz(verbs);
  return { ...personal, filters: [personal.filters[0], { ...personal.filters[1], values: [...personal.filters[1].values, ...impersonal.filters[1].values] }],
    questions: [...personal.questions, ...impersonal.questions] };
}
