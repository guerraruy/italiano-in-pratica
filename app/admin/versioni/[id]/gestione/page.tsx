import { AdminCoverageExport } from "@/components/admin-coverage-export";
import { incrementalIt } from "@/lib/strings/incremental-it";
import { AdminGroupDeletion } from "@/components/admin-group-deletion";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminEditionLifecycle } from "@/components/admin-edition-lifecycle";
import { getEditionLifecycle } from "@/lib/admin/edition-lifecycle";
import { AuthorizationError } from "@/lib/auth/authorization";
import { adminIt } from "@/lib/strings/admin-it";
import { editionLifecycleIt as t } from "@/lib/strings/edition-lifecycle-it";
import { revisionsIt } from "@/lib/strings/revisions-it";
import { importIt } from "@/lib/strings/import-it";
import { it } from "@/lib/strings/it";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function EditionPage({ params }: { params: Promise<{ id: string }> }) {
  let edition;
  try { edition = await getEditionLifecycle((await params).id); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.title}</h1><p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p><Link href="/admin" className="action-secondary">{importIt.back}</Link></section>;
  }
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <h2 className="text-2xl font-bold">{edition.quizTitle} · {it.catalog.version} {edition.number}</h2>
    <p>{primaryCategoryLabel(edition.category)}{edition.display_name ? ` · ${edition.display_name}` : ""}</p>
    <p>{adminIt.visibility[edition.visibility]}</p>
    <dl><dt className="font-bold">{t.updated}</dt><dd>{new Date(edition.updated_at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</dd>
      {edition.lifecycle_by && <><dt className="font-bold">{t.actor}</dt><dd className="break-all">{edition.lifecycle_by}</dd></>}
    </dl>
    {edition.copied_from_revision_id && <Link href={`/admin/revisioni/${edition.copied_from_revision_id}`} className="action-secondary">{t.source}</Link>}
    <AdminEditionLifecycle displayName={edition.display_name} id={edition.id} number={edition.number} visibility={edition.visibility} version={edition.updated_at} activeRevisionId={edition.active_revision_id} />
    <Link href={`/admin/versioni/${edition.id}/aggiungi`} className="action-secondary">{incrementalIt.action}</Link>
    <AdminCoverageExport id={edition.id} category={edition.category} />
    <AdminGroupDeletion id={edition.id} />
    <Link href={`/admin/versioni/${edition.id}/revisioni`} className="action-secondary">{revisionsIt.title}</Link>
    <Link href="/admin" className="action-secondary">{importIt.back}</Link>
  </section>;
}
