import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("server-only", () => ({}));
import { imperativeQuiz, imperativeMixedQuiz } from "@/tests/fixtures/imperative";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { validateQuizJson, splitQuestionData, metadataSchemaV1 } from "@/lib/validation/import-schema";
import { getConjugationCoverage, compareConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { selectQuestions } from "@/lib/quiz/selection";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { practiceConfiguration, practiceDefaults } from "@/lib/catalog/practice-configuration";
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { availableAttemptSizes } from "@/lib/quiz/attempt-size";
import { selectionFiltersSchema } from "@/lib/attempts/validation";
import { AdminConjugationCoverage } from "@/components/admin-conjugation-coverage";
import { Practice } from "@/components/practice";
import type { QuestionMetadata } from "@/lib/quiz/metadata";
const validate = (data: unknown, mode: "draft" | "publish" = "publish") => validateQuizJson(JSON.stringify(data), { mode });
it.each([undefined, "affirmative", "negative"] as const)("selects four persons for polarity %s (eight for both), without answers", polarity => {
  const data = imperativeQuiz(["andare"]);
  const filters = { verb: ["andare"], tense: ["imperativo"], ...(polarity ? { polarity: [polarity] } : {}) };
  expect(validate(data)).toMatchObject({ success: true, warnings: [] });
  const first = selectQuestions(data.questions, filters, data.edition.settings, { random: () => 0 });
  expect(first).toHaveLength(polarity ? 4 : 8);
  expect([...new Set(first.map(q => q.metadata?.person))].sort()).toEqual(["Lei", "noi", "tu", "voi"]);
  expect(JSON.stringify(first)).not.toMatch(/acceptedAnswers|explanation|risposta sintetica/);
  const retry = selectQuestions(data.questions, filters, data.edition.settings, { random: () => 0, previousQuestionIds: first.map(q => q.id) });
  expect(retry.map(q => q.id)).not.toEqual(first.map(q => q.id));
  expect(new Set(retry.map(q => q.id))).toEqual(new Set(first.map(q => q.id)));
});
it.each(["io", "loro", "lui/lei", "lei", undefined])("rejects imperative person %s", person => {
  expect(metadataSchemaV1.safeParse({ verb: "andare", tense: "imperativo", person, polarity: "affirmative" }).success).toBe(false);
});
it.each(["potere", "dovere", "bastare", "appartenere"])("rejects invented imperative for %s while retaining its personal tenses", verb => {
  expect(validate(imperativeQuiz([verb]), "draft").success).toBe(false);
  const base = multiConjugationQuiz(["andare", verb], ["presente"], 1);
  const merged = mergeIncremental(base, JSON.stringify(imperativeQuiz(["andare"])));
  expect(merged).toMatchObject({ success: true, publishable: true });
  if (!merged.success) return;
  const subject = getPracticeFilters(merged.data.questions.map(q => q.metadata!), merged.data.edition.settings).subjects[0];
  expect(practiceConfiguration(subject, practiceDefaults(subject))?.count).toBe(20);
  expect(selectQuestions(merged.data.questions, { verb: ["andare", verb], tense: ["presente", "imperativo"] }, base.edition.settings)).toHaveLength(20);
  expect(getConjugationCoverage(merged.data).combinations.filter(c => c.verb === verb && c.tense === "imperativo")).toEqual([]);
});
it("validates polarity only for imperative; formal Lei is distinct from personal lui/lei", () => {
  for (const metadata of [
    { verb: "andare", tense: "imperativo", person: "tu" },
    { verb: "andare", tense: "presente", person: "Lei" },
    { verb: "andare", tense: "presente", person: "tu", polarity: "negative" },
    { verb: "andare", tense: "gerundio", polarity: "negative" },
    { category: "articoli", polarity: "negative" },
    { verb: "andare", tense: "imperativo", person: "tu", polarity: "both" },
  ]) expect(metadataSchemaV1.safeParse(metadata).success, JSON.stringify(metadata)).toBe(false);
  expect(selectionFiltersSchema.safeParse({ polarity: ["both"] }).success).toBe(false);
  expect(selectionFiltersSchema.safeParse({ polarity: ["negative", "negative"] }).success).toBe(false);
});
it("warns and blocks publication for a missing imperative polarity/person; coverage never fabricates io/loro", () => {
  const data = imperativeQuiz(["andare"]); data.questions.pop();
  expect(validate(data, "draft")).toMatchObject({ success: true, warnings: expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining("voi") })]) });
  expect(validate(data).success).toBe(false);
  expect(getConjugationCoverage(data).combinations).toHaveLength(2);
  for (const c of getConjugationCoverage(data).combinations) expect(Object.keys(c.personCounts)).toEqual(["tu", "Lei", "noi", "voi"]);
  data.questions = data.questions.filter(q => q.metadata?.polarity === "affirmative");
  expect(validate(data).success).toBe(false);
  expect(() => selectQuestions(data.questions, { verb: ["andare"], tense: ["imperativo"] }, data.edition.settings)).toThrow("non è completa");
});
it.each([12, 24, 48, "all"] as const)("preserves whole 6/4/1 blocks at size %s, mixed filters and retry", attemptSize => {
  const data = imperativeMixedQuiz(); expect(validate(data).success).toBe(true);
  const filters = { family: ["conjugation" as const], verb: ["andare", "essere", "fare"], tense: ["presente", "gerundio", "participio passato", "imperativo"] };
  const selected = selectAttemptQuestions(data.questions, filters, data.edition.settings, { attemptSize });
  expect(selected).toHaveLength(attemptSize === "all" ? 48 : attemptSize);
  const blocks = Map.groupBy(selected, q => JSON.stringify([q.metadata?.verb, q.metadata?.tense, q.metadata?.polarity]));
  for (const block of blocks.values()) expect(block).toHaveLength(block[0].metadata?.tense === "imperativo" ? 4 : block[0].metadata?.tense === "presente" ? 6 : 1);
  const negative = selectAttemptQuestions(data.questions, { ...filters, polarity: ["negative"] }, data.edition.settings);
  expect(negative).toHaveLength(36); expect(negative.filter(q => q.metadata?.tense === "presente")).toHaveLength(18);
  expect(negative.filter(q => q.metadata?.polarity === "affirmative")).toHaveLength(0);
});
it("offers exact reachable sizes for four-person blocks and refuses infeasible sizes", () => {
  expect(availableAttemptSizes([4, 4])).toEqual(["all"]);
  expect(availableAttemptSizes([4, 4, 4])).toEqual([12, "all"]);
  expect(availableAttemptSizes([6, 4, 1])).toEqual(["all"]);
  const data = imperativeQuiz(["andare"]);
  expect(() => selectQuestions(data.questions, {}, data.edition.settings, { attemptSize: 12 })).toThrow("Numero di domande");
});
it("publishes additive mixed coverage without changing existing questions and shows both admin polarities", () => {
  const base = multiConjugationQuiz(["andare"], ["presente"], 1), original = structuredClone(base);
  const result = mergeIncremental(base, JSON.stringify(imperativeQuiz(["andare"])));
  expect(result).toMatchObject({ success: true, publishable: true, summary: { total: 14 } });
  expect(base).toEqual(original); if (!result.success) return;
  expect(result.data.questions.slice(0, 6)).toEqual(original.questions);
  render(<AdminConjugationCoverage coverage={compareConjugationCoverage(base, result.data)} />);
  expect(screen.getByText("andare / imperativo / Affermativo")).toBeVisible();
  expect(screen.getByText("andare / imperativo / Negativo")).toBeVisible();
  expect(splitQuestionData(result.data.questions.at(-1)!).publicQuestion.metadata).toMatchObject({ polarity: "negative", person: "voi" });
});
it("prepares default Entrambi and applies polarity without filtering other paradigms", () => {
  const data = imperativeMixedQuiz(["andare"]);
  const subject = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
  const defaults = practiceDefaults(subject); expect(defaults.polarity).toBe("both");
  expect(practiceConfiguration(subject, defaults)).toMatchObject({ count: 16, combinationSizes: [6, 1, 1, 4, 4] });
  expect(practiceConfiguration(subject, { ...defaults, polarity: "negative" })).toMatchObject({ count: 12, filters: { polarity: ["negative"] } });
  expect(practiceConfiguration(subject, { ...defaults, tense: ["imperativo"], polarity: "affirmative" })).toMatchObject({ count: 4 });
  render(<Practice editionId="30000000-0000-4000-8000-000000000001" subject={subject} />);
  expect(screen.getByLabelText("Forma dell’imperativo")).toHaveValue("both");
  for (const label of ["Affermativo", "Negativo", "Entrambi"]) expect(screen.getByRole("option", { name: label })).toBeEnabled();
});
it("rejects polarity on unrelated families and unknown values", () => {
  const data = imperativeQuiz();
  expect(() => selectAttemptQuestions(data.questions, { family: ["conjugation"], polarity: ["forged" as QuestionMetadata["polarity"] & string] }, data.edition.settings)).toThrow();
  expect(() => selectAttemptQuestions([{ id: "a", type: "text-input", prompt: "a", metadata: { category: "articoli" } }], { family: ["grammar"], category: ["articoli"], polarity: ["negative"] }, data.edition.settings)).toThrow();
});
it("shows the 5,000-question limit for All without silently shortening, and permits numeric sizes", async () => {
  const user = (await import("@testing-library/user-event")).default.setup();
  const { Practice } = await import("@/components/practice");
  const verbs = Array.from({ length: 626 }, (_, i) => `verbo-${i}`);
  const subject = { id: "conjugation", label: "Coniugazioni", controls: [
    { key: "verb", label: "Verbo", multiple: true, options: verbs.map(value => ({ value, label: value })) },
    { key: "tense", label: "Tempo verbale", multiple: true, options: [{ value: "imperativo", label: "imperativo" }] },
  ], selections: verbs.map(verb => ({ values: { verb, tense: "imperativo" }, filters: { family: ["conjugation" as const], verb: [verb], tense: ["imperativo"] }, count: 8 })) };
  render(<Practice editionId="30000000-0000-4000-8000-000000000001" subject={subject} />);
  await user.click(screen.getByRole("radio", { name: "Tutte le domande disponibili" }));
  expect(screen.getByText("5008 domande previste")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Il test supera il limite di 5.000 domande");
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  await user.click(screen.getByRole("radio", { name: "12 domande — Test breve" }));
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
});
it("keeps apostrophes distinct from the accented dì when grading dire", async () => {
  const { scoreAnswer } = await import("@/lib/quiz/scoring");
  const key = { questionId: "dire", type: "text-input" as const, acceptedAnswers: ["di'", "di’"] };
  expect(scoreAnswer(key, " DI' ")).toBe(true); expect(scoreAnswer(key, "di’")).toBe(true);
  expect(scoreAnswer(key, "dì")).toBe(false); expect(scoreAnswer(key, "di")).toBe(false);
});
it("matches an independent reachable-sum oracle across mixed 6/4/1 pools", () => {
  for (let p = 0; p < 5; p++) for (let i = 0; i < 5; i++) for (let f = 0; f < 5; f++) {
    const sizes = [...Array<number>(p).fill(6), ...Array<number>(i).fill(4), ...Array<number>(f).fill(1)];
    let reachable = new Set([0]);
    for (const cost of sizes) reachable = new Set([...reachable, ...[...reachable].map(sum => sum + cost)]);
    expect(availableAttemptSizes(sizes)).toEqual(sizes.length ? [12,24,48,"all"].filter(size => size === "all" || reachable.has(size as number)) : []);
  }
});
