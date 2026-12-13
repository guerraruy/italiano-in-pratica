import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { getAdminCategories } from "@/lib/admin/category-display";
import { AuthorizationError } from "@/lib/auth/authorization";
import { AdminCategories } from "@/components/admin-categories";
import { categoryDisplayIt as t } from "@/lib/strings/category-display-it";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function CategoriesPage() {
  let categories;
  try { categories = await getAdminCategories(); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section><h1 className="text-3xl font-bold">{t.title}</h1><p role="alert">{error instanceof AuthorizationError ? t.denied : t.unavailable}</p></section>;
  }
  return <section className="space-y-5">
    <Link href="/admin" className="action-secondary">{t.back}</Link>
    <h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1><p>{t.intro}</p>
    <AdminCategories initial={categories} />
  </section>;
}
