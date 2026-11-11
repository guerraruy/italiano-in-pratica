import { basicQuiz } from "./import-schema";

/** Synthetic only. Never represents the owner's educational collection. */
export function subtopicQuiz(mixed = false, count = 4) {
  const data = basicQuiz();
  data.quiz = { slug: "sottoargomenti-sintetici", title: "Sottoargomenti sintetici" };
  data.edition.title = "Raccolta sintetica";
  data.filters = [{ key: "subtopic", label: "Sottoargomenti", values: ["luogo", "tempo"], labels: [{ value: "luogo", label: "Preposizioni di luogo" }, { value: "tempo", label: "Preposizioni di tempo" }] }];
  data.questions = Array.from({ length: count }, (_, index) => ({
    ...structuredClone(data.questions[index % 2]), id: `sotto-${index}`,
    prompt: `Completa la frase sintetica ${index + 1}.`,
    metadata: { category: "preposizioni", ...(mixed && index === count - 1 ? {} : { subtopic: index % 2 ? "tempo" : "luogo" }) },
  }));
  return data;
}
export function legacySubtopicQuiz() {
  const data = subtopicQuiz();
  data.questions = data.questions.map(q => ({ ...q, metadata: { category: q.metadata?.subtopic === "tempo" ? "Preposizioni di tempo" : "Preposizioni di luogo" } }));
  data.filters = [{ key: "category", label: "Argomento", values: ["Preposizioni di luogo", "Preposizioni di tempo"] }];
  return data;
}
