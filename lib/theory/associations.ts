import "server-only";
import type { CatalogQuiz } from "@/lib/catalog/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { readLesson } from "./lessons";

// Verified against the owner's published group; stable family slug + group number.
export const theoryExercises: Record<string, { quizSlug: string; edition: number }> = {
  "congiuntivo-che-di-infinito": { quizSlug: "congiuntivo-che-o-di-infinito", edition: 1 },
};
export function publishedExerciseHref(lessonSlug: string, catalog: CatalogQuiz[]): string | null {
  const association = Object.hasOwn(theoryExercises, lessonSlug) ? theoryExercises[lessonSlug] : undefined;
  if (!association) return null;
  const quiz = catalog.find(quiz => quiz.slug === association.quizSlug);
  return quiz?.editions.some(edition => edition.number === association.edition && edition.questionCount > 0)
    ? `/catalogo/${quiz.slug}/${association.edition}` : null;
}
export async function getLessonExercise(slug: string) {
  const association = Object.hasOwn(theoryExercises, slug) ? theoryExercises[slug] : undefined;
  if (!association) return null;
  try { return publishedExerciseHref(slug, await getCatalog(association.quizSlug)); }
  catch { return null; } // Optional practice links must not prevent studying during an outage.
}
export async function getExerciseLessons(quizSlug: string, edition: number) {
  const slugs = Object.keys(theoryExercises).filter(slug => {
    const association = theoryExercises[slug];
    return association.quizSlug === quizSlug && association.edition === edition;
  });
  return (await Promise.all(slugs.map(slug => readLesson(slug)))).filter(lesson => lesson !== null);
}
