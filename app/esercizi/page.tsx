import { redirect } from "next/navigation";
import { z } from "zod";
import Link from "@/components/page-link";
import { Catalog } from "@/components/catalog";
import { quickGroups } from "@/lib/catalog/catalog";
import { catalogCategoryPage, categoryPage } from "@/lib/catalog/pages";
import { getCatalog } from "@/lib/catalog/queries";
import { getPublicCategorySettings } from "@/lib/categories/read";

async function loadGroups(id: string) {
  "use server";
  const category = z.string().min(1).max(4096).parse(id);
  const page = await categoryPage(category);
  const result = quickGroups(page.quizzes, page.next);
  if (!result.next && result.groups.length === 1) redirect(result.groups[0].href);
  return result;
}

export default async function ExercisesPage({ searchParams }: { searchParams?: Promise<{ cursor?: string }> }) {
  const { cursor } = (await searchParams) ?? {};
  // A partial page cannot prove that a category has only one published group.
  // For larger catalogs, resolve just the chosen category on demand.
  const [first, settings] = await Promise.all([cursor ? null : categoryPage(), getPublicCategorySettings()]);
  if (first && !first.next) return <Catalog quizzes={first.quizzes} settings={settings} />;

  const page = await catalogCategoryPage(cursor);
  if (!page) return <Catalog quizzes={await getCatalog()} settings={settings} />;
  return <>
    <Catalog quizzes={[]} categoryIds={page.ids} settings={settings} paginated={Boolean(cursor || page.next)} loadAction={loadGroups} />
    {page.next && <Link className="action-secondary mt-4" href={`?cursor=${encodeURIComponent(page.next)}`}>Altre categorie</Link>}
    {cursor && <Link className="action-secondary ml-3 mt-4" href="/esercizi">Prima pagina</Link>}
  </>;
}
