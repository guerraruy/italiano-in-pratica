import { AdminDashboard } from "@/components/admin-dashboard";
import { groupDeletionIt } from "@/lib/strings/group-deletion-it";
import { editionLifecycleIt } from "@/lib/strings/edition-lifecycle-it";
import { publicationIt } from "@/lib/strings/publication-it";
import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { AdminSession } from "@/components/admin-session";
import { getAdminCatalog } from "@/lib/admin/catalog";
import { AuthorizationError } from "@/lib/auth/authorization";
import { adminIt } from "@/lib/strings/admin-it";
import { importIt } from "@/lib/strings/import-it";
import { it } from "@/lib/strings/it";

export const dynamic = "force-dynamic";
export const metadata = { title: adminIt.title, robots: { index: false, follow: false } };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ pubblicato?: string; gestione?: string; nome?: string; eliminato?: string }> }) {
  let quizzes;
  try { quizzes = await getAdminCatalog(); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6">
      <h1 className="text-3xl font-bold">{adminIt.title}</h1>
      <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : adminIt.unavailable}</p>
      <AdminSession logout />
      <Link href="/catalogo" className="action-secondary">{it.catalog.back}</Link>
    </section>;
  }
  const query = await searchParams;
  return <section className="-my-6 space-y-4 sm:-my-14">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-bold tracking-tight sm:text-3xl">{adminIt.title}</h1>
      <Link href="/admin/importa" className="action-primary gap-2 px-3 py-2 text-base sm:px-4">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 16V3m-6 6 6-6 6 6M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>
        </svg>
        {importIt.title}
      </Link>
    </div>
    {query.pubblicato === "1" && <p role="status">{publicationIt.success}</p>}
    {query.gestione === "1" && <p role="status">{editionLifecycleIt.success}</p>}
    {query.nome === "1" && <p role="status">{editionLifecycleIt.nameSuccess}</p>}
    {query.eliminato === "1" && <p role="status">{groupDeletionIt.success}</p>}
    <AdminDashboard quizzes={quizzes} />
  </section>;
}
