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
  if (setup.selective?.simpleRevision) {
    const title = groupDisplayName(quiz, edition);
    // Suppress a matching count in the heading only. Keep the published title intact.
    const countSuffix = /\s+[—–-]\s+(\d+) esercizi\s*$/iu;
    const heading = Number(title.match(countSuffix)?.[1]) === edition.questionCount
      ? title.replace(countSuffix, "").trim() || title : title;
    const studyLinks = lessons.map(lesson =>
      <Link key={lesson.slug} href={`/teoria/${lesson.slug}`}
        className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary-ink hover:underline">
        <svg aria-hidden="true" className="shrink-0" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14" />
        </svg>
        <span>{theoryIt.study}{lessons.length > 1 ? `: ${lesson.title}` : ""}</span>
      </Link>);
    return <SelectivePractice key={setup.editionId} {...setup} categoryHref={categoryHref(quiz.primaryCategory)} studyLinks={studyLinks}>
      <h1 className="text-[1.65rem] font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl">{heading}</h1>
    </SelectivePractice>;
  }
  const PracticeComponent = setup.selective ? SelectivePractice : Practice;
  return <PracticeComponent key={setup.editionId} {...setup} categoryHref={categoryHref(quiz.primaryCategory)}>
    <p className="mb-2 text-sm font-medium text-primary">{primaryCategoryLabel(quiz.primaryCategory)}</p>
    <h1 className="text-3xl font-semibold break-words text-primary-ink">{groupDisplayName(quiz, edition)}</h1>
    {lessons.map(lesson => <Link key={lesson.slug} href={`/teoria/${lesson.slug}`} className="action-secondary mt-4">{theoryIt.study}{lessons.length > 1 ? `: ${lesson.title}` : ""}</Link>)}
  </PracticeComponent>;
}
