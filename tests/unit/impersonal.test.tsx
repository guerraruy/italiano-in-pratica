import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("server-only", () => ({}));
import { impersonalQuiz, mixedConjugationQuiz } from "@/tests/fixtures/impersonal";
import { basicQuiz } from "@/tests/fixtures/import-schema";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { validateQuizJson, splitQuestionData } from "@/lib/validation/import-schema";
import { conjugationParadigm } from "@/lib/quiz/conjugation-paradigm";
import { getConjugationCoverage, compareConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { selectQuestions } from "@/lib/quiz/selection";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { practiceConfiguration, practiceDefaults } from "@/lib/catalog/practice-configuration";
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { QuestionPrompt } from "@/components/question-prompt";
import { AdminConjugationCoverage } from "@/components/admin-conjugation-coverage";
const validate = (data: unknown, mode: "draft" | "publish" = "publish") => validateQuizJson(JSON.stringify(data), { mode });
it.each(["gerundio", "participio passato"])("accepts a complete person-free %s set", form => {
  const data = impersonalQuiz(["andare"], [form]);
  expect(validate(data)).toMatchObject({ success: true, warnings: [] });
  expect(getConjugationCoverage(data).combinations[0]).toMatchObject({ paradigm: "impersonal-single-form", requiredCount: 1, questionCount: 1, missingPersons: [], complete: true });
  expect(conjugationParadigm(form).persons).toEqual([]);
});
it.each(["presente", "futuro semplice", "congiuntivo presente", "forma sconosciuta", "Gerundio", "gerundio composto"])("preserves personal interpretation of %s", tense => {
  const data = multiConjugationQuiz(["andare"], [tense], 1);
  expect(conjugationParadigm(tense).id).toBe("personal-six-person"); expect(validate(data).success).toBe(true);
  delete data.questions[0].metadata!.person;
  expect(validate(data, "draft")).toMatchObject({ success: false, errors: expect.arrayContaining([expect.objectContaining({ path: "questions[0].metadata.person" })]) });
});
it.each(["io", "none", "impersonal"])("rejects contradictory impersonal person %s in both modes", person => {
  const data = impersonalQuiz(); Object.assign(data.questions[0].metadata!, { person });
  for (const mode of ["draft", "publish"] as const) expect(validate(data, mode)).toMatchObject({ success: false, errors: expect.arrayContaining([expect.objectContaining({ path: "questions[0].metadata.person" })]) });
});
it.each(["verb", "tense"] as const)("requires impersonal %s", key => {
  const data = impersonalQuiz(); delete data.questions[0].metadata![key]; expect(validate(data, "draft").success).toBe(false);
});
it("rejects duplicate IDs and mixed pronoun metadata while retaining generic grammar", () => {
  const data = impersonalQuiz(); data.questions[1].id = data.questions[0].id; expect(validate(data).success).toBe(false);
  data.questions.pop(); Object.assign(data.questions[0].metadata!, { category: "ne" }); expect(validate(data).success).toBe(false);
  expect(validate(basicQuiz()).success).toBe(true);
});
it.each(["missing", "duplicate"])("warns in drafts and blocks publication for %s impersonal combinations", kind => {
  const data = mixedConjugationQuiz();
  if (kind === "missing") data.questions = data.questions.filter(q => !(q.metadata?.verb === "essere" && q.metadata.tense === "gerundio"));
  else data.questions.push({ ...data.questions.at(-1)!, id: "duplicate-form" });
  expect(validate(data, "draft")).toMatchObject({ success: true, warnings: expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining("esattamente una domanda impersonale") })]) });
  expect(validate(data).success).toBe(false); expect(getConjugationCoverage(data).complete).toBe(false);
});
it("retains personal alternatives without permitting missing slots", () => {
  const data = mixedConjugationQuiz(); data.questions.push({ ...data.questions[0], id: "alternative" }); expect(validate(data).success).toBe(true);
  data.questions = data.questions.filter(q => !(q.metadata?.verb === "andare" && q.metadata.tense === "presente" && q.metadata.person === "loro"));
  expect(validate(data, "draft").warnings).toEqual([expect.objectContaining({ message: expect.stringContaining("loro") })]); expect(validate(data).success).toBe(false);
});
it.each([["presente", 6], ["gerundio", 1], ["participio passato", 1], ["futuro semplice", 6], ["congiuntivo presente", 6]] as const)("selects %s as %i questions with fresh retry", (tense, count) => {
  const data = mixedConjugationQuiz(); const filters = { verb: ["andare"], tense: [tense] };
  const first = selectQuestions(data.questions, filters, data.edition.settings);
  const retry = selectQuestions(data.questions, filters, data.edition.settings, { previousQuestionIds: first.map(q => q.id) });
  expect(first).toHaveLength(count); expect(retry).toHaveLength(count);
  if (count === 1) { expect(first[0].metadata).not.toHaveProperty("person"); expect(retry).toEqual(first); }
  else expect(retry.map(q => q.id)).not.toEqual(first.map(q => q.id));
  expect(JSON.stringify(first)).not.toMatch(/acceptedAnswers|explanation|risposta sintetica/);
});
it("uses mixed Cartesian 6/1 counts and metadata-only actual controls", () => {
  const data = mixedConjugationQuiz(); expect(validate(data).success).toBe(true); expect(data.questions).toHaveLength(40);
  expect(selectQuestions(data.questions, {}, data.edition.settings)).toHaveLength(40);
  const subject = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
  expect(subject.controls.map(c => c.key)).toEqual(["verb", "tense"]);
  expect(practiceConfiguration(subject, practiceDefaults(subject))?.count).toBe(40);
  expect(practiceConfiguration(subject, { verb: ["andare"], tense: ["gerundio"] })?.count).toBe(1);
  expect(getPracticeFilters(multiConjugationQuiz().questions.map(q => q.metadata!)).subjects[0].controls[1].options.map(o => o.value)).not.toContain("gerundio");
});
it("refuses missing or duplicate impersonal selections instead of silently narrowing", () => {
  const data = impersonalQuiz(["andare", "essere"]); data.questions.pop();
  expect(() => selectQuestions(data.questions, { verb: ["andare", "essere"], tense: ["gerundio", "participio passato"] }, data.edition.settings)).toThrow();
  data.questions.push({ ...data.questions[0], id: "extra" });
  expect(() => selectQuestions(data.questions, { verb: ["andare"], tense: ["gerundio"] }, data.edition.settings)).toThrow("esattamente una domanda");
});
it("appends impersonal forms to personal content without changing the base", () => {
  const base = multiConjugationQuiz(["andare", "essere"], ["presente"], 1), original = structuredClone(base);
  const result = mergeIncremental(base, JSON.stringify(impersonalQuiz(["andare", "essere"])));
  expect(result).toMatchObject({ success: true, publishable: true, summary: { existing: 12, incoming: 4, total: 16 } });
  expect(base).toEqual(original); if (!result.success) return;
  expect(result.data.questions.slice(0, 12)).toEqual(original.questions);
  expect(getConjugationCoverage(result.data).complete).toBe(true);
});
it("shows the authored impersonal prompt and no fake person in learner/admin coverage", () => {
  const data = impersonalQuiz(["andare"], ["gerundio"]);
  render(<><QuestionPrompt question={splitQuestionData(data.questions[0]).publicQuestion} /><AdminConjugationCoverage coverage={compareConjugationCoverage(data, data)} /></>);
  expect(screen.getByText(data.questions[0].prompt)).toBeVisible(); expect(screen.queryByText("Persona")).not.toBeInTheDocument();
  expect(screen.getByText(/è richiesta esattamente una domanda/)).toBeVisible(); expect(screen.queryByText("io")).not.toBeInTheDocument();
});
