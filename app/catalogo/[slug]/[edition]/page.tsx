import Link from "next/link";
import { notFound } from "next/navigation";
import { Practice } from "@/components/practice";
import { getPracticeSetup } from "@/lib/catalog/practice";
import { QuizDescription } from "@/components/catalog";
import { editionLabel } from "@/lib/catalog/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Dettagli della versione" };
export default async function EditionPage({ params }: { params: Promise<{ slug: string; edition: string }> }) {
  const { slug, edition: number } = await params;
  const quiz = (await getCatalog(slug)).find((quiz) => quiz.slug === slug);
  const edition = quiz?.editions.find((edition) => String(edition.number) === number);
  if (!quiz || !edition) notFound();
  const setup = await getPracticeSetup(slug, edition.number);
  if (!setup) notFound();
  return <>
    <Link className="action-secondary mb-8" href="/catalogo">{it.catalog.back}</Link>
    <p className="mb-3 font-medium text-emerald-800">{quiz.title}</p>
    <h1 className="text-4xl font-semibold text-emerald-950">{editionLabel(edition)}</h1>
    <QuizDescription quiz={quiz} />
    <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
      <p className="text-xl font-semibold">{edition.questionCount} {it.catalog.questions}</p>
      <Link className="action-secondary mt-6" href={`/catalogo/${quiz.slug}`}>{it.catalog.editions}</Link>
    </div>
    <Practice {...setup} />
  </>;
}
