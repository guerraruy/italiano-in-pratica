import { AdminGroupCoverageExport } from "@/components/admin-group-coverage-export";
import { redirect } from "next/navigation";
import { AdminIncremental } from "@/components/admin-incremental";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { AuthorizationError } from "@/lib/auth/authorization";
import { incrementalIt as t } from "@/lib/strings/incremental-it";
import { adminIt } from "@/lib/strings/admin-it";
import { getGroupWorkingSource, getLegacyImportOverview } from "@/lib/admin/incremental";
import { getScalableContext } from "@/lib/admin/scalable-imports";

export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function IncrementalPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ avanzate?: string }> }) {
  const { id } = await params;
  if ((await searchParams).avanzate !== "1") redirect(`/admin/importa?gruppo=${encodeURIComponent(id)}`);
  let group;
  let scalable;
  let overview;
  try {
    const source = await getGroupWorkingSource(id);
    scalable = await getScalableContext(source.revisionId, true);
    if (!scalable) {
      group = source.group;
      overview = await getLegacyImportOverview(group.active_revision_id, source.draftId);
    }
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p>;
  }
  if (scalable) redirect(`/admin/importa?gruppo=${encodeURIComponent(id)}`);
  if (!group || !overview || group.visibility === "archived") return <p role="alert">{t.unavailable}</p>;
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.action}</h1>
    <section aria-label="Situazione del gruppo" className="space-y-2 rounded-xl border border-stone-400 p-4">
      <h2 className="text-xl font-bold">{group.display_name ?? overview.draft?.title ?? overview.active?.title ?? group.quizTitle}</h2>
      <p>{primaryCategoryLabel(group.category)} · Gruppo {group.number}</p>
      <p>{overview.active ? `Pubblicazione attiva: revisione ${overview.active.number} · ${overview.active.count} domande` : "Nessuna pubblicazione attiva."}</p>
      <p>{overview.draft ? `Bozza · revisione ${overview.draft.number} · ${overview.draft.count} domande salvate` : "La prima aggiunta confermata creerà una bozza dalla pubblicazione attiva."}</p>
      {overview.draft?.lastBatch && <p>Ultimo lotto confermato: {overview.draft.lastBatch} domande aggiunte.</p>}
    </section>
    <AdminIncremental id={id} /><AdminGroupCoverageExport id={id} />
  </section>;
}
