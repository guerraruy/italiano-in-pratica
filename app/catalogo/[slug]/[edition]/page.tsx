import { notFound } from "next/navigation";
import { SelectivePractice } from "@/components/selective-practice";
import { Practice } from "@/components/practice";
import { getPracticeSetup } from "@/lib/catalog/practice";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { categoryHref, groupDisplayName } from "@/lib/catalog/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import Link from "@/components/page-link";
import { getExerciseLessons } from "@/lib/theory/associations";
import { theoryIt } from "@/lib/strings/theory-it";
export const metadata = { title: "Dettagli del gruppo" };
export default async function EditionPage({ params }: { params: Promise<{ slug: string; edition: string }> }) {
  const { slug, edition: number } = await params;
  const quiz = (await getCatalog(slug, Number(number))).find((quiz) => quiz.slug === slug);
  const edition = quiz?.editions.find((edition) => String(edition.number) === number);
  if (!quiz || !edition) notFound();
  const setup = await getPracticeSetup(slug, edition.number);
  if (!setup) notFound();
  const lessons = await getExerciseLessons(slug, edition.number);
  const PracticeComponent = setup.selective ? SelectivePractice : Practice;
  return <PracticeComponent key={setup.editionId} {...setup} categoryHref={categoryHref(quiz.primaryCategory)}>
    <p className="mb-2 text-sm font-medium text-primary">{primaryCategoryLabel(quiz.primaryCategory)}</p>
    <h1 className="text-3xl font-semibold break-words text-primary-ink">{groupDisplayName(quiz, edition)}</h1>
    {lessons.map(lesson => <Link key={lesson.slug} href={`/teoria/${lesson.slug}`} className="action-secondary mt-4">{theoryIt.study}{lessons.length > 1 ? `: ${lesson.title}` : ""}</Link>)}
  </PracticeComponent>;
}
