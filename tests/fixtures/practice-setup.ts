import type { PracticeSubject } from "@/lib/attempts/public-attempt";

// Browser-safe configuration stand-ins for interaction/result component tests.
export const genericSubjects: PracticeSubject[] = [{ id: "unclassified", label: "Altri esercizi", controls: [], selections: [{ values: {}, filters: { family: ["unclassified"] }, count: 2 }] }];
export const verbSubjects: PracticeSubject[] = [{
  id: "conjugation", label: "Coniugazione dei verbi",
  controls: [{ key: "verb", label: "Verbo", options: [{ value: "", label: "Tutte le opzioni" }, { value: "andare", label: "andare" }] }],
  selections: [{ values: { verb: "" }, filters: { family: ["conjugation"] }, count: 6 }, { values: { verb: "andare" }, filters: { family: ["conjugation"], verb: ["andare"] }, count: 6 }],
}];
