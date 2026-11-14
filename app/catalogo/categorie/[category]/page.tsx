import { getPublicCategorySettings } from "@/lib/categories/read";
import { categoryDisplay } from "@/lib/categories/display";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryVersions } from "@/components/catalog";
import { catalogCategories, decodeCategoryParam } from "@/lib/catalog/catalog";
import { getCatalog } from "@/lib/catalog/queries";
import { it } from "@/lib/strings/it";
export const metadata = { title: "Gruppi della categoria" };
export default async function CategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const { category: encodedId } = await params;
  const id = decodeCategoryParam(encodedId);
  if (id === null) notFound();
  const category = catalogCategories(await getCatalog()).find((item) => item.id === id);
  if (!category) notFound();
  return <>
    <Link className="action-secondary mb-8" href="/catalogo">{it.catalog.back}</Link>
    <h1 className="text-4xl font-semibold text-primary-ink">{categoryDisplay(id, await getPublicCategorySettings()).title}</h1>
    <CategoryVersions quizzes={category.quizzes} />
  </>;
}
