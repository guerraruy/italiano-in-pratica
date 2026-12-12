import { AdminContentExport } from "@/components/admin-content-export";
import { groupDeletionIt } from "@/lib/strings/group-deletion-it";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { editionLifecycleIt } from "@/lib/strings/edition-lifecycle-it";
import { revisionsIt } from "@/lib/strings/revisions-it";
import { publicationIt } from "@/lib/strings/publication-it";
import Link from "next/link";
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
  return <section className="space-y-8">
    <h1 className="text-3xl font-bold text-primary-ink">{adminIt.title}</h1>
    {(await searchParams).pubblicato === "1" && <p role="status">{publicationIt.success}</p>}
    {(await searchParams).gestione === "1" && <p role="status">{editionLifecycleIt.success}</p>}
    {(await searchParams).nome === "1" && <p role="status">{editionLifecycleIt.nameSuccess}</p>}
    {(await searchParams).eliminato === "1" && <p role="status">{groupDeletionIt.success}</p>}
    <nav aria-label={adminIt.title} className="flex flex-wrap items-start gap-4">
      <a href="#test" className="action-secondary">{adminIt.list}</a>
      <Link href="/admin/importa" className="action-primary">{importIt.title}</Link>
      <Link href="/admin/categorie" className="action-secondary">Gestione categorie</Link>
      <Link href="/admin/studenti" className="action-secondary">Gestione studenti</Link>
      <AdminSession logout />
    </nav>
    <AdminContentExport />
    <section id="test" className="space-y-5">
      <h2 className="text-2xl font-bold">{adminIt.list}</h2>
      <p>{adminIt.description}</p>
      {!quizzes.length && <p>{adminIt.empty}</p>}
      {quizzes.map((quiz) => <article key={quiz.id} className="space-y-4 rounded-xl border border-stone-300 bg-white p-5">
        <h3 className="text-xl font-bold">{quiz.title}</h3>
        {quiz.category && <p>{primaryCategoryLabel(quiz.category)}</p>}
        {!quiz.editions.length && <p>{adminIt.noEditions}</p>}
        <ul className="space-y-5">{quiz.editions.map((edition) => <li key={edition.number} className="space-y-2">
          <h4 className="font-bold">{it.catalog.version} {edition.number}{edition.displayName ? ` — ${edition.displayName}` : ""} · {adminIt.visibility[edition.visibility]}</h4>
          <Link href={`/admin/versioni/${edition.id}/gestione`} className="action-secondary">{editionLifecycleIt.title}</Link>
          <p>{edition.hasDraft ? adminIt.hasDraft : adminIt.noDraft}</p>
          {edition.visibility !== "archived" && (edition.draftId || edition.visibility === "published") &&
            <Link href={`/admin/importa?gruppo=${edition.id}`} className="action-secondary">{edition.draftId ? "Continua la bozza" : "Aggiungi domande"}</Link>}
          <Link href={`/admin/versioni/${edition.id}/revisioni`} className="action-secondary">{revisionsIt.title}</Link>
          {edition.draftId && <Link href={`/admin/bozze/${edition.draftId}`} className="action-secondary">{importIt.preview}</Link>}
        </li>)}</ul>
      </article>)}
    </section>
  </section>;
}
