import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { CategoryVersions } from "@/components/catalog";
import { categoryGroups, groupDisplayName, type CatalogQuiz } from "@/lib/catalog/catalog";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { practiceConfiguration, practiceDefaults } from "@/lib/catalog/practice-configuration";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { expandedPool, pronounQuiz } from "@/tests/fixtures/import-schema";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { selectQuestions } from "@/lib/quiz/selection";

it("flattens both historical families, keeping duplicate numbers/names distinct without family headings, levels or revision titles", () => {
  const base: CatalogQuiz = { slug: "pronomi", title: "Pronomi", primaryCategory: "pronouns", description: null, level: "B1/B2", topic: null, categories: [], editions: [
    { number: 1, title: "Versione 1", questionCount: 32, categories: [] },
    { number: 2, title: "Versione 2", displayName: "Completare la frase", questionCount: 96, categories: [] },
  ] };
  const quizzes = [base, { ...base, slug: "pronomi-personali", title: "Pronomi personali", editions: [
    { ...base.editions[0], title: "Identificare il pronome — 32 domande" },
    { ...base.editions[1] },
  ] }];
  const groups = categoryGroups(quizzes);
  expect(new Set(groups.map(g => g.name)).size).toBe(4);
  expect(primaryCategoryLabel("pronouns")).toBe("Pronomi personali — forme semplici");
  const { container } = render(<CategoryVersions quizzes={quizzes} />);
  expect(screen.getAllByRole("link")).toHaveLength(4);
  expect(screen.getAllByRole("heading")).toHaveLength(4);
  expect(screen.getByRole("heading", { name: "Identificare il pronome" })).toBeInTheDocument();
  expect(container).not.toHaveTextContent(/Versione|B1|B2|Argomento/);
  for (const group of groups) expect(screen.getByRole("link", { name: `${group.name} ${group.edition.questionCount} domande disponibili` })).toHaveAttribute("href", group.href);
});

it.each([1, 3, 5])("matches counts and exact eligible IDs for all 15 subsets of a %i×32 all-questions group", copies => {
  const data = expandedPool(pronounQuiz(), copies);
  data.edition.settings.questionSelection = "all-questions";
  const subject = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
  const categories = subject.controls[0].options.map(o => o.value);
  expect(practiceDefaults(subject)).toEqual({ category: categories });
  expect(practiceConfiguration(subject, { category: [] })).toBeUndefined();
  expect(practiceConfiguration(subject, { category: ["forged"] })).toBeUndefined();
  for (let mask = 1; mask < 16; mask++) {
    const selected = categories.filter((_, index) => mask & (1 << index));
    const config = practiceConfiguration(subject, { category: selected })!;
    expect(config.count).toBe(selected.length * copies * 8);
    const questions = selectAttemptQuestions(data.questions, config.filters, data.edition.settings);
    expect(questions).toHaveLength(config.count);
    expect(new Set(questions.map(q => q.id))).toEqual(new Set(data.questions.filter(q => selected.includes(q.metadata!.category!)).map(q => q.id)));
  }
});
it("counts unequal pools and combines OR within a dimension with AND across dimensions", () => {
  const data = expandedPool(pronounQuiz(), 3);
  data.edition.settings.questionSelection = "all-questions";
  data.questions.push({ ...data.questions[0], id: "uneven" });
  const subject = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
  expect(practiceConfiguration(subject, practiceDefaults(subject))?.count).toBe(97);
  expect(practiceConfiguration(subject, { category: ["direct-unstressed", "indirect-stressed"] })?.count).toBe(49);
  const selected = selectQuestions(data.questions, { category: ["direct-unstressed", "indirect-stressed"], pronounVariant: ["io", "tu"] }, data.edition.settings);
  expect(selected.length).toBe(13);
  expect(selected.every(q => ["direct-unstressed", "indirect-stressed"].includes(q.metadata!.category!) && ["io", "tu"].includes(q.metadata!.pronounVariant!))).toBe(true);
});

it("reuses configuration matching for OR across values and AND across independent controls", () => {
  const subject = {
    id: "grammar", label: "Esercizi", controls: [
      { key: "category", label: "Categoria", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { key: "tense", label: "Tempo", options: [{ value: "presente", label: "Presente" }, { value: "passato", label: "Passato" }] },
    ], selections: [
      { values: { category: "a", tense: "presente" }, filters: { category: ["a"], tense: ["presente"] }, count: 2 },
      { values: { category: "b", tense: "presente" }, filters: { category: ["b"], tense: ["presente"] }, count: 3 },
      { values: { category: "a", tense: "passato" }, filters: { category: ["a"], tense: ["passato"] }, count: 7 },
    ],
  };
  expect(practiceConfiguration(subject, { category: ["a", "b"], tense: "presente" })).toEqual({ filters: { category: ["a", "b"], tense: ["presente"] }, count: 5 });
  expect(practiceConfiguration(subject, { category: ["a"], tense: "passato" })?.count).toBe(7);
  expect(practiceConfiguration(subject, { category: ["a", "b"], tense: "passato" })).toBeUndefined();
});

it("preserves explicitly assigned names verbatim even when they resemble a historical generic title", () => {
  const quiz: CatalogQuiz = { slug: "pronomi", title: "Pronomi", primaryCategory: "pronouns", description: null, level: null, topic: null, categories: [], editions: [] };
  const edition = { number: 1, title: "Versione 1", questionCount: 32, categories: [] };
  expect(groupDisplayName(quiz, { ...edition, displayName: "Gruppo 7" })).toBe("Gruppo 7");
  expect(groupDisplayName(quiz, { ...edition, displayName: "Versione 7" })).toBe("Versione 7");
  expect(groupDisplayName(quiz, edition)).toBe("Pronomi · Gruppo 1");
});
