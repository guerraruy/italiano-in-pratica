import { Catalog } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { it } from "@/lib/strings/it";
export const metadata = { title: it.catalog.navigation };
export default async function CatalogPage() {
  return <Catalog quizzes={await getCatalog()} />;
}
