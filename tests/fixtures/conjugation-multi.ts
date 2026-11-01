import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { basicQuiz } from "./import-schema";

/** Synthetic personal paradigms; never imported into the everyday project. */
export function multiConjugationQuiz(verbs = ["andare", "essere", "avere", "parlare", "dormire"], tenses = ["presente", "imperfetto", "futuro semplice"], copies = 2): QuizImportV1 {
  return { ...basicQuiz(), quiz: { slug: "coniugazioni-multiple", title: "Coniugazione dei verbi" },
    edition: { number: 1, title: "Coniugazioni — Risposta scritta", settings: { shuffleQuestions: true, shuffleOptions: false, correctionMode: "after-submit" } },
    filters: [{ key: "verb", label: "Verbo", values: verbs }, { key: "tense", label: "Tempo verbale", values: tenses }],
    questions: verbs.flatMap((verb, v) => tenses.flatMap((tense, t) => CONJUGATION_PERSONS.flatMap((person, p) => Array.from({ length: copies }, (_, c) => ({
      id: `v${v}-t${t}-p${p}-c${c}`, type: "text-input" as const,
      prompt: `Coniuga '${verb}' al ${tense}: ${person}`, metadata: { verb, tense, person },
      acceptedAnswers: ["risposta sintetica"], explanation: "Spiegazione sintetica protetta PM3-07.",
    }))))) };
}
