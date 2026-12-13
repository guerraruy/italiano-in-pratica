import Link from "@/components/page-link";
import { notFound } from "next/navigation";
import { CategoryVersions } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { categoryHref } from "@/lib/catalog/catalog";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Gruppi del test" };
export default async function QuizPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const quiz = (await getCatalog(slug)).find((quiz) => quiz.slug === slug);
  if (!quiz) notFound();
  return <>
    <Link className="action-secondary mb-8" href={categoryHref(quiz.primaryCategory)}>{it.catalog.backCategory}</Link>
    <h1 className="text-4xl font-semibold text-primary-ink">{primaryCategoryLabel(quiz.primaryCategory)}</h1>
    <CategoryVersions quizzes={[quiz]} />
  </>;
}
