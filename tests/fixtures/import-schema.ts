import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { CONJUGATION_PERSONS, PRONOUN_CATEGORIES, LEGACY_PRONOUN_VARIANTS } from "@/lib/quiz/metadata";

// Synthetic validation fixtures only, never the final official educational dataset.
export function basicQuiz(): QuizImportV1 {
  return {
    schemaVersion: 1,
    quiz: { slug: "grammatica", title: "Grammatica italiana", description: "Esercizi di ripasso.", level: "B1" },
    edition: { number: 1, title: "Versione 1", settings: { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" } },
    filters: [],
    questions: [
      { id: "pronome-1", metadata: { category: "articoli" }, type: "multiple-choice", prompt: "Completa: Vedo Luca e ___ saluto.", options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }], correctOptionId: "a", explanation: "Il pronome diretto maschile singolare è «lo»." },
      { id: "accordo-1", metadata: { category: "articoli" }, type: "text-input", prompt: "Completa al passato prossimo: io ___ a casa (andare).", acceptedAnswers: ["sono andato", "sono andata"], explanation: "Con essere il participio concorda con il soggetto." },
    ],
  };
}

export function conjugationQuiz(verbs = ["andare"]): QuizImportV1 {
  const quiz = basicQuiz();
  quiz.filters = [{ key: "verb", label: "Verbo", values: verbs }, { key: "tense", label: "Tempo verbale", values: ["passato prossimo"] }];
  const answers = [["sono andato", "sono andata"], ["sei andato", "sei andata"], ["è andato", "è andata"], ["siamo andati", "siamo andate"], ["siete andati", "siete andate"], ["sono andati", "sono andate"]];
  quiz.questions = verbs.flatMap((verb, verbIndex) => CONJUGATION_PERSONS.map((person, index) => ({
    id: `verbo-${verbIndex}-${index}`,
    type: "text-input" as const,
    prompt: `Coniuga «${verb}» al passato prossimo: ${person}.`,
    metadata: { verb, tense: "passato prossimo", person },
    // Artificial verb labels in capacity tests have deliberately synthetic keys.
    acceptedAnswers: verb === "andare" ? answers[index] : [`risposta sintetica ${index}`],
  })));
  return quiz;
}

export function pronounQuiz(): QuizImportV1 {
  const quiz = basicQuiz();
  quiz.filters = [{ key: "category", label: "Categoria", values: Object.keys(PRONOUN_CATEGORIES) }];
  const answers = {
    "direct-unstressed": ["mi", "ti", "lo", "la", "ci", "vi", "li", "le"],
    "direct-stressed": ["me", "te", "lui", "lei", "noi", "voi", "loro", "loro"],
    "indirect-unstressed": ["mi", "ti", "gli", "le", "ci", "vi", "gli", "gli"],
    "indirect-stressed": ["a me", "a te", "a lui", "a lei", "a noi", "a voi", "a loro", "a loro"],
  };
  quiz.questions = (Object.keys(PRONOUN_CATEGORIES) as Array<keyof typeof PRONOUN_CATEGORIES>).flatMap((category) => Object.entries(LEGACY_PRONOUN_VARIANTS).map(([variant, label], index) => ({
    id: `${category}-${variant}`,
    type: "text-input" as const,
    prompt: `Scrivi il pronome: ${PRONOUN_CATEGORIES[category]}, ${label}.`,
    metadata: { category, pronounVariant: variant as keyof typeof LEGACY_PRONOUN_VARIANTS },
    acceptedAnswers: [answers[category][index]],
  })));
  return quiz;
}

// Repeat slots with distinct IDs to exercise pool coverage, not content quality.
export function expandedPool(quiz: QuizImportV1, questionsPerSlot: number): QuizImportV1 {
  return {
    ...quiz,
    questions: quiz.questions.flatMap((question) => Array.from(
      { length: questionsPerSlot },
      (_, index) => ({ ...question, id: `${question.id}-exercise-${index + 1}` }),
    )),
  };
}
