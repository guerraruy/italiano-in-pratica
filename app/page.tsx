import Link from "@/components/page-link";
import { catalogCategoryPage } from "@/lib/catalog/pages";
import { getPublicCategorySettings } from "@/lib/categories/read";
import { Catalog } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";

export default async function HomePage({searchParams}: {searchParams?:Promise<{cursor?:string}>} = {}) {
  const {cursor}=(await searchParams)??{};
  const page=await catalogCategoryPage(cursor);
  return <><Catalog quizzes={page?[]:await getCatalog()} categoryIds={page?.ids} settings={await getPublicCategorySettings()} />
    {page?.next&&<Link className="action-secondary mt-4" href={`?cursor=${encodeURIComponent(page.next)}`}>Altre categorie</Link>}
    {cursor&&<Link className="action-secondary ml-3 mt-4" href="/">Prima pagina</Link>}
  </>;
}
