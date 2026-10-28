import { PRONOUN_CATEGORIES } from "@/lib/quiz/metadata";

export type CatalogEdition = { number: number; title: string; questionCount: number; categories: string[] };
export type CatalogQuiz = {
  slug: string; title: string; description: string | null; level: string | null;
  topic: string | null; categories: string[]; editions: CatalogEdition[];
};
export type CatalogFilters = { level?: string; topic?: string; category?: string };
export function filterCatalog(quizzes: CatalogQuiz[], filters: CatalogFilters) {
  return quizzes.filter((quiz) => (!filters.level || quiz.level === filters.level) &&
    (!filters.topic || quiz.topic === filters.topic) &&
    (!filters.category || quiz.categories.includes(filters.category)));
}
export function categoryLabel(value: string) {
  return Object.hasOwn(PRONOUN_CATEGORIES, value)
    ? PRONOUN_CATEGORIES[value as keyof typeof PRONOUN_CATEGORIES]
    : value;
}
export function filterValues(quizzes: CatalogQuiz[], key: keyof CatalogFilters) {
  return [...new Set(quizzes.flatMap((quiz) => key === "category" ? quiz.categories : quiz[key] ? [quiz[key]!] : []))]
    .sort((a, b) => a.localeCompare(b, "it"));
}

export function editionLabel(edition: CatalogEdition) {
  const version = `Versione ${edition.number}`;
  return edition.title === version ? version : `${version} — ${edition.title}`;
}
