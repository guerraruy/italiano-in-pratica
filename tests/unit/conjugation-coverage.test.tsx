import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("server-only", () => ({}));
import { getConjugationCoverage, compareConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { conjugationQuiz, expandedPool, basicQuiz } from "@/tests/fixtures/import-schema";
import { validateQuizJson } from "@/lib/validation/import-schema";
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { AdminCoverageExport } from "@/components/admin-coverage-export";
import { AdminConjugationCoverage } from "@/components/admin-conjugation-coverage";
import { coverageIt as t } from "@/lib/strings/coverage-it";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";

it("reports all six covered slots and actual alternatives without mutating content", () => {
  const data = expandedPool(conjugationQuiz(), 3), original = structuredClone(data);
  const c = getConjugationCoverage(data);
  expect(c).toMatchObject({ questionCount: 18, verbs: ["andare"], tenses: ["passato prossimo"], complete: true });
  expect(c.combinations).toHaveLength(1);
  expect(c.combinations[0]).toMatchObject({ personCounts: { io: 3, tu: 3, "lui/lei": 3, noi: 3, voi: 3, loro: 3 }, coveredPersons: [...CONJUGATION_PERSONS], missingPersons: [], questionCount: 18 });
  expect(data).toEqual(original);
});
it("represents advertised absent combinations and incomplete persons with unchanged validator diagnostics", () => {
  const data = conjugationQuiz(["andare", "essere"]); data.filters[1].values.push("imperfetto"); data.questions.pop();
  const coverage = getConjugationCoverage(data); expect(coverage.combinations).toHaveLength(4); expect(coverage.questionCount).toBe(11);
  expect(coverage.combinations.find(c => c.verb === "essere" && c.tense === "passato prossimo")?.missingPersons).toEqual(["loro"]);
  expect(coverage.combinations.find(c => c.verb === "andare" && c.tense === "imperfetto")).toMatchObject({ questionCount: 0, missingPersons: [...CONJUGATION_PERSONS], complete: false });
  const draft = validateQuizJson(JSON.stringify(data), { mode: "draft" }); expect(draft.success).toBe(true); expect(draft.warnings).toHaveLength(14);
  expect(draft.warnings.filter(w => w.message.includes("richiede almeno una domanda"))).toHaveLength(13);
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(false);
});
it("does not invent Cartesian publication requirements without both advertised filters", () => {
  const data = conjugationQuiz(["andare", "essere"]); data.filters = [];
  data.questions.filter(q => q.metadata!.verb === "essere").forEach(q => { q.metadata!.tense = "imperfetto"; });
  const coverage = getConjugationCoverage(data); expect(coverage.combinations).toHaveLength(2); expect(coverage.complete).toBe(true);
  expect(coverage.verbs).toEqual(["andare", "essere"]); expect(coverage.tenses).toEqual(["passato prossimo", "imperfetto"]);
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
});
it("previews the requested 6 → 36 pool with exactly 30 additions", () => {
  const before = conjugationQuiz(); const after = conjugationQuiz(["andare", "essere", "avere"]); after.filters[1].values.push("imperfetto");
  after.questions.push(...after.questions.map(q => ({ ...q, id: `${q.id}-imperfetto`, metadata: { ...q.metadata!, tense: "imperfetto" } })));
  const incoming = { ...after, questions: after.questions.filter(q => !before.questions.some(old => old.id === q.id)) };
  const result = mergeIncremental(before, JSON.stringify(incoming)); expect(result.success).toBe(true); if (!result.success) return;
  expect(result.summary).toMatchObject({ existing: 6, incoming: 30, total: 36 });
  expect(result.coverage).toMatchObject({ beforeQuestionCount: 6, afterQuestionCount: 36, completeCombinations: 6, incompleteCombinations: 0, complete: true });
  expect(result.coverage!.combinations.filter(c => c.origin === "added")).toHaveLength(5); expect(result.publishable).toBe(true);
  expect(result.data.questions.slice(0, 6)).toEqual(before.questions);
});
it("separates grammatical completeness and publication eligibility, and omits coverage on other subjects", () => {
  const data = conjugationQuiz(); data.edition.settings.shuffleQuestions = false;
  const incoming = structuredClone(data); incoming.questions.forEach(q => { q.id += "-alt"; });
  const result = mergeIncremental(data, JSON.stringify(incoming)); expect(result).toMatchObject({ success: true, coverage: { complete: true }, publishable: false });
  const other = basicQuiz(); other.questions.forEach(q => { q.id += "-new"; });
  expect(mergeIncremental(basicQuiz(), JSON.stringify(other))).toMatchObject({ success: true, coverage: null });
});
it("renders Italian responsive slot counts, missing persons and explicit existing/new/absent combinations", () => {
  const before = conjugationQuiz(), after = conjugationQuiz(["andare", "essere"]); after.filters[1].values.push("imperfetto");
  after.questions.push({ ...before.questions[0], id: "partial", metadata: { ...before.questions[0].metadata!, tense: "imperfetto" } });
  render(<AdminConjugationCoverage coverage={compareConjugationCoverage(before, after)} />);
  expect(screen.getByRole("region", { name: t.title })).toBeInTheDocument();
  expect(screen.getByText(t.incomplete)).toBeInTheDocument(); expect(screen.getByText(`${t.completeCount}: 2 · ${t.incompleteCount}: 2`)).toBeInTheDocument();
  expect(screen.getByText(`${t.existing} · ${t.rowComplete}`)).toBeInTheDocument();
  expect(screen.getByText(`${t.missing} · ${t.rowIncomplete}`)).toBeInTheDocument();
  expect(screen.getByText(`${t.missingPersons}: tu, lui/lei, noi, voi, loro`)).toBeInTheDocument();
});
it("offers a same-origin download for conjugations and omits it for pronouns/articles", () => {
  const { rerender } = render(<AdminCoverageExport id="group" category="conjugation" />);
  expect(screen.getByRole("link", { name: t.export })).toHaveAttribute("href", "/api/admin/editions/group/coverage");
  expect(screen.getByRole("link", { name: t.export })).toHaveAttribute("download");
  for (const category of ["pronouns", "grammar:articoli"]) {
    rerender(<AdminCoverageExport id="group" category={category} />); expect(screen.queryByRole("link")).not.toBeInTheDocument();
  }
});
