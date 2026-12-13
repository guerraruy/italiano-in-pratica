import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { getRevisionHistory } from "@/lib/admin/revisions";
import { AuthorizationError } from "@/lib/auth/authorization";
import { adminIt } from "@/lib/strings/admin-it";
import { revisionsIt as t } from "@/lib/strings/revisions-it";
import { importIt } from "@/lib/strings/import-it";
import { it } from "@/lib/strings/it";
import { requireAdmin } from "@/lib/auth/authorization";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
const date = (value: string) => new Date(value).toLocaleString("it-IT", { timeZone: "Europe/Rome" });
export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  let history;
  let scalable;
  try {
    const { client } = await requireAdmin();
    const { data, error } = await client.from("edition_revisions").select("id").eq("edition_id", (await params).id).order("number", { ascending: false }).limit(1);
    if (error) throw new Error();
    scalable = data?.[0] ? await getScalableContext(data[0].id, true) : null;
    if (scalable?.backend === "legacy" && scalable.generation === null) scalable = null;
    if (!scalable) history = await getRevisionHistory((await params).id);
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.title}</h1><p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.failed}</p><Link href="/admin" className="action-secondary">{importIt.back}</Link></section>;
  }
  if (scalable) return <AdminPagedQuestions key={scalable.revisionId} initial={scalable} initialList="history" />;
  if (!history) return <p role="alert">{t.failed}</p>;
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <h2 className="text-2xl font-bold">{history.quizTitle} · {it.catalog.version} {history.editionNumber}</h2>
    <p>{t.immutable}</p>
    {!history.revisions.length && <p>{t.empty}</p>}
    <ol className="space-y-5">{history.revisions.map(revision => <li key={revision.id} className="space-y-3 rounded-xl border border-stone-300 bg-white p-5">
      <h3 className="text-xl font-bold">{t.revision} {revision.number} · {revision.title}</h3>
      <p>{revision.status === "draft" ? t.draft : revision.id === history.activeRevisionId ? t.current : t.previous}</p>
      <dl><dt className="font-bold">{t.created}</dt><dd>{date(revision.created_at)}</dd>
        <dt className="font-bold">{t.updated}</dt><dd>{date(revision.updated_at)}</dd>
        {revision.published_at && <><dt className="font-bold">{t.published}</dt><dd>{date(revision.published_at)}</dd></>}
        <dt className="font-bold">{t.actor}</dt><dd className="break-all">{revision.edited_by ?? t.unknown}</dd>
      </dl>
      {revision.source_revision_id && <Link href={`/admin/revisioni/${revision.source_revision_id}`} className="action-secondary">{t.source}</Link>}
      <Link href={revision.status === "draft" ? `/admin/bozze/${revision.id}` : `/admin/revisioni/${revision.id}`} className="action-secondary">{revision.status === "draft" ? importIt.preview : t.inspect}</Link>
    </li>)}</ol>
    <Link href="/admin" className="action-secondary">{importIt.back}</Link>
  </section>;
}
