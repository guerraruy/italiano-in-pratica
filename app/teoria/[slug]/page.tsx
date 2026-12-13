import Link from "@/components/page-link";
import { notFound } from "next/navigation";
import { TheoryMarkdown } from "@/components/theory-markdown";
import { readLesson } from "@/lib/theory/lessons";
import { getLessonExercise } from "@/lib/theory/associations";
import { theoryIt } from "@/lib/strings/theory-it";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const lesson = await readLesson((await params).slug);
  if (!lesson) notFound();
  return { title: lesson.title, description: lesson.summary };
}
export default async function LessonPage({ params }: Props) {
  const lesson = await readLesson((await params).slug);
  if (!lesson) notFound();
  const practiceHref = await getLessonExercise(lesson.slug);
  return <div className="mx-auto min-w-0 max-w-3xl">
    <Link href="/teoria" className="action-secondary mb-8">{theoryIt.back}</Link>
    <article aria-label={lesson.title}><TheoryMarkdown markdown={lesson.markdown} /></article>
    {practiceHref && <Link href={practiceHref} className="action-primary mt-8">{theoryIt.practice}</Link>}
  </div>;
}
