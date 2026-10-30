import { PRONOUN_SUBJECTS } from "@/lib/quiz/metadata";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";

export type CatalogEdition = { number: number; title: string; questionCount: number; categories: string[] };
export type CatalogQuiz = {
  slug: string; title: string; description: string | null; level: string | null;
  primaryCategory: string; topic: string | null; categories: string[]; editions: CatalogEdition[];
};
export function catalogCategories(quizzes: CatalogQuiz[]) {
  const available = [...new Set(quizzes.filter((quiz) => quiz.editions.some((edition) => edition.questionCount > 0)).map((quiz) => quiz.primaryCategory))];
  return available.map((id) => ({ id, label: primaryCategoryLabel(id), quizzes: quizzes.filter((quiz) => quiz.primaryCategory === id) }))
    .sort((a, b) => a.label.localeCompare(b.label, "it"));
}
export function categoryHref(category: string) { return `/catalogo/categorie/${encodeURIComponent(category)}`; }
/** App Router supplies encoded dynamic segment values. Decode only at this
 * route boundary; stored identifiers (including literal percent signs) stay exact. */
export function decodeCategoryParam(value: string): string | null {
  try { return decodeURIComponent(value); }
  catch { return null; }
}
export function categoryLabel(value: string) {
  return Object.hasOwn(PRONOUN_SUBJECTS, value) ? PRONOUN_SUBJECTS[value as keyof typeof PRONOUN_SUBJECTS] : value;
}
export function editionLabel(edition: CatalogEdition) {
  const version = `Gruppo ${edition.number}`;
  return edition.title === version ? version : `${version} — ${edition.title}`;
}
