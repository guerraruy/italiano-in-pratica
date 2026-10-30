import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { expandedPool, pronounQuiz, conjugationQuiz, basicQuiz } from "@/tests/fixtures/import-schema";
import { splitQuestionData, validateQuizJson } from "@/lib/validation/import-schema";
import { selectQuestions } from "@/lib/quiz/selection";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { PRONOUN_SUBJECTS } from "@/lib/quiz/metadata";

function group(copies: number) {
  const data = expandedPool(pronounQuiz(), copies);
  data.edition.settings.questionSelection = "all-questions";
  return data;
}
it.each([1, 3, 5, 10])("all-questions retains every eligible question once with %i questions per variant", copies => {
  const data = group(copies);
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
  const pool = data.questions.map(q => splitQuestionData(q).publicQuestion);
  const filters = { category: ["direct-unstressed"] };
  const selected = selectQuestions(pool, filters, data.edition.settings, { random: () => 0 });
  expect(selected).toHaveLength(copies * 8);
  expect(new Set(selected.map(q => q.id))).toEqual(new Set(pool.filter(q => q.metadata?.category === "direct-unstressed").map(q => q.id)));
  expect(selected.map(q => q.id)).not.toEqual(pool.filter(q => q.metadata?.category === "direct-unstressed").map(q => q.id));
  const retry = selectQuestions(pool, filters, data.edition.settings, { random: () => 0, previousQuestionIds: selected.map(q => q.id) });
  expect(retry.map(q => q.id)).not.toEqual(selected.map(q => q.id));
  expect(new Set(retry.map(q => q.id))).toEqual(new Set(selected.map(q => q.id)));
  const setup = getPracticeFilters(pool.map(q => q.metadata!), data.edition.settings).subjects[0];
  expect(setup.selections.find(s => s.values.type === "direct" && s.values.form === "unstressed")?.count).toBe(copies * 8);
});
it("filters all-questions by variant without silently filling other variants", () => {
  const data = group(5);
  const selected = selectQuestions(data.questions, { category: ["direct-stressed"], pronounVariant: ["tu"] }, data.edition.settings);
  expect(selected).toHaveLength(5);
  expect(selected.every(q => q.metadata?.category === "direct-stressed" && q.metadata.pronounVariant === "tu")).toBe(true);
});
it("preserves absent-policy JSON, legacy 32-question sampling and six-person conjugations", () => {
  const legacy = expandedPool(pronounQuiz(), 5);
  const result = validateQuizJson(JSON.stringify(legacy), { mode: "publish" });
  expect(result.success).toBe(true);
  if (!result.success) return;
  expect(result.data.edition.settings).not.toHaveProperty("questionSelection");
  expect(selectQuestions(legacy.questions, {}, legacy.edition.settings)).toHaveLength(32);
  legacy.edition.settings.questionSelection = "one-per-slot";
  expect(selectQuestions(legacy.questions, {}, legacy.edition.settings)).toHaveLength(32);
  const verbs = expandedPool(conjugationQuiz(), 5);
  expect(selectQuestions(verbs.questions, {}, verbs.edition.settings)).toHaveLength(6);
  verbs.edition.settings.questionSelection = "all-questions";
  expect(validateQuizJson(JSON.stringify(verbs), { mode: "publish" }).success).toBe(false);
});
it("publication checks coverage, never equal counts, and rejects unsupported policy, metadata and answers", () => {
  const data = group(3);
  data.questions.push({ ...data.questions[0], id: "extra" });
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
  const uneven = selectQuestions(data.questions, { category: ["direct-unstressed"] }, data.edition.settings);
  expect(uneven).toHaveLength(25);
  expect(new Set(uneven.map(q => q.id)).size).toBe(25);
  data.questions = data.questions.filter(q => q.metadata?.pronounVariant !== "io");
  expect(validateQuizJson(JSON.stringify(data), { mode: "draft" })).toMatchObject({ success: true });
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(false);
  const base = group(1);
  for (const change of [
    (d: typeof base) => { Object.assign(d.edition.settings, { questionSelection: "first-eight" }); },
    (d: typeof base) => { d.questions[0].metadata!.category = "unsupported-pronoun"; },
    (d: typeof base) => { Object.assign(d.questions[0].metadata!, { pronounVariant: "lui/lei" }); },
    (d: typeof base) => { Object.assign(d.questions[0], { acceptedAnswers: [] }); },
    (d: typeof base) => { d.questions[1].id = d.questions[0].id; },
  ]) {
    const invalid = structuredClone(base); change(invalid);
    expect(validateQuizJson(JSON.stringify(invalid), { mode: "draft" }).success).toBe(false);
  }
});
it.each(["reflexive-unstressed", "reflexive-stressed", "ne", "reflexive-ne"])("represents %s without artificial eight-variant coverage", category => {
  const data = basicQuiz(); data.filters = [];
  data.edition.settings.questionSelection = "all-questions";
  data.questions = [{ id: "synthetic", type: "text-input", prompt: "Esercizio sintetico.", metadata: { category }, acceptedAnswers: ["risposta"] }];
  expect(primaryCategory(data.questions[0].metadata)).toBe("pronouns");
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
  const setup = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
  expect(setup.selections[0].count).toBe(1);
  expect(Object.values(PRONOUN_SUBJECTS)).toContain(category === "ne" ? "Particella ne" : PRONOUN_SUBJECTS[category as keyof typeof PRONOUN_SUBJECTS]);
  data.questions[0].metadata!.pronounVariant = "loro";
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(category !== "ne");
  delete data.edition.settings.questionSelection;
  expect(validateQuizJson(JSON.stringify(data), { mode: "draft" }).success).toBe(false);
});
it("offers consistent type/form filters for mixed future pronoun subjects, including invariant ne", () => {
  const categories = ["reflexive-unstressed", "reflexive-stressed", "ne", "reflexive-ne"];
  const subject = getPracticeFilters(categories.map(category => ({ category })), {
    questionSelection: "all-questions", shuffleQuestions: true, shuffleOptions: false,
  }).subjects[0];
  expect(subject.id).toBe("pronouns");
  expect(subject.controls[0].options.map(o => o.label)).toEqual(["Tutti", "Riflessivi", "Particella ne", "Riflessivi + ne"]);
  const ne = subject.selections.find(s => s.values.type === "ne" && s.values.form === "invariant")!;
  expect(ne.count).toBe(1); expect(ne.filters.category).toEqual(["ne"]);
  expect(subject.selections.some(s => s.values.type === "ne" && s.values.form === "stressed")).toBe(false);
});
