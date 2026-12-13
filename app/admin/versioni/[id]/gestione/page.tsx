import { requireAdmin } from "@/lib/auth/authorization";
import { hasCompanionStorage } from "@/lib/admin/scalable-lifecycle";
import { nativeAdminAvailable } from "@/lib/admin/scalable-transport";
import { AdminGroupCoverageExport } from "@/components/admin-group-coverage-export";
import { incrementalIt } from "@/lib/strings/incremental-it";
import { AdminGroupDeletion } from "@/components/admin-group-deletion";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import Link from "@/components/page-link";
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
  let canManage = false;
  let companion = false;
  let revisions: { id: string; number: number; title: string; status: string }[] = [];
  try {
    edition = await getEditionLifecycle((await params).id);
    const { client } = await requireAdmin();
    const { data } = await client.from("edition_revisions").select("id,number,title,status").eq("edition_id", edition.id)
      .or(edition.active_revision_id ? `status.eq.draft,id.eq.${edition.active_revision_id}` : "status.eq.draft").order("number", { ascending: false }).limit(3);
    revisions = data ?? [];
    companion = await hasCompanionStorage(client, edition.id);
    canManage = !companion || await nativeAdminAvailable();
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.title}</h1><p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p><Link href="/admin" className="action-secondary">{importIt.back}</Link></section>;
  }
  const drafts = revisions.filter(revision => revision.status === "draft");
  const active = revisions.find(revision => revision.id === edition.active_revision_id);
  const groupName = edition.display_name ?? drafts[0]?.title ?? active?.title ?? edition.quizTitle;
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <h2 className="text-2xl font-bold">{groupName} · {it.catalog.version} {edition.number}</h2>
    <p>{primaryCategoryLabel(edition.category)}</p>
    <p>{adminIt.visibility[edition.visibility]}</p>
    <p>{active ? `${edition.visibility === "published" ? "Pubblicazione attiva" : "Ultima revisione pubblicata"}: revisione ${active.number} · ${active.title}` : edition.active_revision_id ? "Dettagli della pubblicazione attiva non disponibili." : "Nessuna pubblicazione attiva."}</p>
    <p>{drafts.length === 1 ? `Bozza esistente: revisione ${drafts[0].number} · ${drafts[0].title}` : drafts.length > 1 ? incrementalIt.ambiguous : "Nessuna bozza in lavorazione."}</p>
    {edition.visibility !== "archived" && drafts.length <= 1 && (drafts.length || edition.active_revision_id) &&
      <Link href={`/admin/importa?gruppo=${edition.id}`} className="action-primary">{drafts.length ? "Continua la bozza" : incrementalIt.action}</Link>}
    <dl><dt className="font-bold">{t.updated}</dt><dd>{new Date(edition.updated_at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</dd>
      {edition.lifecycle_by && <><dt className="font-bold">{t.actor}</dt><dd className="break-all">{edition.lifecycle_by}</dd></>}
    </dl>
    {edition.copied_from_revision_id && <Link href={`/admin/revisioni/${edition.copied_from_revision_id}`} className="action-secondary">{t.source}</Link>}
    {canManage ? <AdminEditionLifecycle displayName={edition.display_name} id={edition.id} number={edition.number} visibility={edition.visibility} version={edition.updated_at} activeRevisionId={edition.active_revision_id} /> : <p role="status">Gestione del nuovo archivio non ancora abilitata.</p>}
    <AdminGroupCoverageExport id={edition.id} />
    {canManage && <AdminGroupDeletion id={edition.id} />}
    <Link href={`/admin/versioni/${edition.id}/revisioni`} className="action-secondary">{revisionsIt.title}</Link>
    <Link href="/admin" className="action-secondary">{importIt.back}</Link>
  </section>;
}
