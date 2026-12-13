import { PRONOUN_SUBJECTS } from "@/lib/quiz/metadata";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";

export type CatalogEdition = { number: number; title: string; displayName?: string | null; questionCount: number; categories: string[] };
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

/** Display metadata never rewrites the authored immutable revision title. */
export function groupDisplayName(quiz: Pick<CatalogQuiz, "title"> & Partial<CatalogQuiz>, edition: Pick<CatalogEdition, "number" | "title" | "displayName"> & Partial<CatalogEdition>) {
  if (edition.displayName !== null && edition.displayName !== undefined) return edition.displayName;
  const title = edition.title.replace(/\s*[—–-]\s*\d+ domande(?: disponibili)?\s*$/iu, "");
  return /^(?:Versione|Gruppo)\s+\d+$/iu.test(title) ? `${quiz.title} · Gruppo ${edition.number}` : title;
}
export function categoryGroups(quizzes: CatalogQuiz[]) {
  const groups = quizzes.flatMap((quiz) => quiz.editions.map((edition) => ({
    href: `/catalogo/${quiz.slug}/${edition.number}`, name: groupDisplayName(quiz, edition), quiz, edition,
  })));
  const labelled = groups.map((group) => ({ ...group, name: groups.filter((other) => other.name === group.name).length > 1
    ? `${group.name} · ${group.quiz.title} · Gruppo ${group.edition.number}` : group.name }));
  return labelled.map((group) => ({ ...group, name: labelled.filter((other) => other.name === group.name).length > 1
    ? `${group.name} · ${group.quiz.slug}` : group.name }));
}

/** Only return public navigation fields across the client boundary. */
export function quickGroups(quizzes: CatalogQuiz[], next: string | null = null) {
  const groups = categoryGroups(quizzes).filter(group => group.edition.questionCount > 0)
    .map(({ href, name, edition }) => ({ href, name, count: edition.questionCount }));
  return { groups, next };
}
export type QuickGroups = ReturnType<typeof quickGroups>;
