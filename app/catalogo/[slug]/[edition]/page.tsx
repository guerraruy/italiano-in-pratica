import Link from "next/link";
import { notFound } from "next/navigation";
import { Practice } from "@/components/practice";
import { getPracticeSetup } from "@/lib/catalog/practice";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { categoryHref, groupDisplayName } from "@/lib/catalog/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Dettagli del gruppo" };
export default async function EditionPage({ params }: { params: Promise<{ slug: string; edition: string }> }) {
  const { slug, edition: number } = await params;
  const quiz = (await getCatalog(slug)).find((quiz) => quiz.slug === slug);
  const edition = quiz?.editions.find((edition) => String(edition.number) === number);
  if (!quiz || !edition) notFound();
  const setup = await getPracticeSetup(slug, edition.number);
  if (!setup) notFound();
  return <>
    <Link className="action-secondary mb-8" href={categoryHref(quiz.primaryCategory)}>{it.catalog.backCategory}</Link>
    <p className="mb-3 font-medium text-primary">{primaryCategoryLabel(quiz.primaryCategory)}</p>
    <h1 className="text-4xl font-semibold text-primary-ink">{groupDisplayName(quiz, edition)}</h1>
    <Practice key={setup.editionId} {...setup} />
  </>;
}
