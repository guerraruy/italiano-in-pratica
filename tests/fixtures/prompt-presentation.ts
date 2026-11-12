import type { QuizImportV1 } from "@/lib/validation/import-schema";

/** Small synthetic content for disposable tests, never the owner's dataset. */
export function promptPresentationQuiz(): QuizImportV1 {
  return {
    schemaVersion: 1,
    quiz: { slug: "leggibilita-sintetica", title: "Leggibilità sintetica" },
    edition: { number: 1, title: "Frasi e note", settings: { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" } },
    filters: [],
    questions: [
      { id: "choice-note", type: "multiple-choice", metadata: { category: "preposizioni" },
        prompt: "Il responsabile telefonerà ___ sei mesi.\nNota: Il momento è nel futuro rispetto a ora, quando l’attività sarà già conclusa: considera attentamente il rapporto fra questi due momenti.",
        options: [{ id: "fra", text: "fra" }, { id: "da", text: "da" }], correctOptionId: "fra", explanation: "Si indica un momento futuro." },
      { id: "typed-note", type: "text-input", metadata: { category: "preposizioni" },
        prompt: "È l’amica ___ cui ti ho parlato.\nNota: Mantieni l’accento e l’apostrofo.\nQuesta è una seconda riga della nota.", acceptedAnswers: ["di"], explanation: "Parlare di qualcuno." },
      { id: "ci-ne", type: "text-input", metadata: { category: "preposizioni" },
        prompt: "Parliamo di questa possibilità.\n→ ___ parliamo.\nNota: Conserva il significato della frase iniziale.", acceptedAnswers: ["Ne"], explanation: "Ne sostituisce il complemento introdotto da di." },
      { id: "whole-sentence", type: "multiple-choice", metadata: { category: "preposizioni" },
        prompt: "Quale frase è corretta?", options: [{ id: "a", text: "Vado a Roma." }, { id: "b", text: "Vado in Roma." }], correctOptionId: "a" },
      { id: "literal", type: "text-input", metadata: { category: "preposizioni" },
        prompt: "La parola Nota: è nel testo. <img src=x onerror=alert(1)>\n→ Completa: ___.", acceptedAnswers: ["testo"] },
    ],
  };
}
