import { redirect } from "next/navigation";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { AdminImport } from "@/components/admin-import";
import { AdminAdvancedImport } from "@/components/admin-advanced-import";
import { getAdminCatalog } from "@/lib/admin/catalog";
import { ImportError } from "@/lib/admin/import";
import { readImportDestination } from "@/lib/admin/import-destination";
import type { ImportDestination } from "@/lib/admin/scalable-import-model";
import { importIt as t } from "@/lib/strings/import-it";
import { adminIt } from "@/lib/strings/admin-it";
import Link from "@/components/page-link";

export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function ImportPage({ searchParams }: { searchParams: Promise<{ gruppo?: string; avanzate?: string }> }) {
  const { gruppo, avanzate } = await searchParams;
  let catalog: Awaited<ReturnType<typeof getAdminCatalog>> = [];
  try {
    if (avanzate === "1") await requireAdmin();
    else catalog = await getAdminCatalog();
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : adminIt.unavailable}</p>;
  }
  if (avanzate === "1") return <section className="space-y-6">
    <h1 className="text-3xl font-bold">Opzioni avanzate di importazione</h1>
    <Link href="/admin/importa" className="action-secondary">Torna all’importazione</Link>
    <AdminAdvancedImport />
  </section>;
  const groups = catalog.flatMap(quiz => quiz.editions.filter(group => group.visibility !== "archived" && (group.hasDraft || group.visibility === "published"))
    .map(group => ({ id: group.id, label: `${group.displayName ?? quiz.title} · Gruppo ${group.number}` })));
  let destination: ImportDestination | undefined;
  let error = "";
  if (gruppo) {
    try { destination = await readImportDestination(gruppo); }
    catch (failure) { error = failure instanceof ImportError ? failure.message : t.unavailable; }
  }
  return <section className="space-y-6">
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <AdminImport groups={groups} initialGroup={gruppo} initialDestination={destination} initialError={error} />
  </section>;
}
