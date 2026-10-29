import Link from "next/link";
import { notFound } from "next/navigation";
import { EditionLinks, QuizDescription } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { categoryHref } from "@/lib/catalog/catalog";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Versioni del test" };
export default async function QuizPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const quiz = (await getCatalog(slug)).find((quiz) => quiz.slug === slug);
  if (!quiz) notFound();
  return <>
    <Link className="action-secondary mb-8" href={categoryHref(quiz.primaryCategory)}>{it.catalog.backCategory}</Link>
    <h1 className="text-4xl font-semibold text-emerald-950">{quiz.title}</h1>
    <QuizDescription quiz={quiz} />
    <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5 sm:p-8">
      <h2 className="text-2xl font-semibold">{it.catalog.editions}</h2>
      <p className="mt-3 text-stone-600">{it.catalog.choose}</p><EditionLinks quiz={quiz} />
    </section>
  </>;
}
