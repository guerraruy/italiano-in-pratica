import { getPublicCategorySettings } from "@/lib/categories/read";
import { categoryDisplay } from "@/lib/categories/display";
import Link from "@/components/page-link";
import { notFound } from "next/navigation";
import { CategoryVersions } from "@/components/catalog";
import { decodeCategoryParam } from "@/lib/catalog/catalog";
import { categoryPage } from "@/lib/catalog/pages";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Gruppi della categoria" };
export default async function CategoryPage({ params, searchParams }: { params: Promise<{ category: string }>; searchParams:Promise<{cursor?:string}> }) {
  const { category: encodedId } = await params;
  const id = decodeCategoryParam(encodedId);
  if (id === null) notFound();
  const {cursor}=await searchParams;
  const page=await categoryPage(id,cursor);
  if(!page.quizzes.length)notFound();
  return <>
    <Link className="action-secondary mb-8" href="/catalogo">{it.catalog.back}</Link>
    <h1 className="text-4xl font-semibold text-primary-ink">{categoryDisplay(id, await getPublicCategorySettings()).title}</h1>
    <CategoryVersions quizzes={page.quizzes} />
    {page.next&&<Link className="action-secondary mt-4" href={`?cursor=${encodeURIComponent(page.next)}`}>Altri gruppi</Link>}
    {cursor&&<Link className="action-secondary ml-3 mt-4" href="?">Prima pagina</Link>}
  </>;
}
