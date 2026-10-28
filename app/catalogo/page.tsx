import { Catalog } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { it } from "@/lib/strings/it";
export const metadata = { title: it.catalog.navigation };
export default async function CatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : undefined;
  return <Catalog quizzes={await getCatalog()} filters={{ level: value("level"), topic: value("topic"), category: value("category") }} />;
}
