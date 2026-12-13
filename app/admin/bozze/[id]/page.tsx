import { importReport } from "@/lib/admin/subtopic-import";
import { AdminIncrementalAudit } from "@/components/admin-incremental-audit";
import { revisionsIt } from "@/lib/strings/revisions-it";
import { AdminPublication } from "@/components/admin-publication";
import Link from "@/components/page-link";
import { editorIt } from "@/lib/strings/editor-it";
import { redirect } from "next/navigation";
import { getDraftPreview } from "@/lib/admin/import";
import { AuthorizationError } from "@/lib/auth/authorization";
import { splitQuestionData } from "@/lib/validation/import-schema";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import { importIt as t } from "@/lib/strings/import-it";
import { categoryLabel } from "@/lib/catalog/catalog";
import { PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { adminIt } from "@/lib/strings/admin-it";
import { getLegacyImportOverview } from "@/lib/admin/incremental";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";

export const dynamic = "force-dynamic";
export const metadata = { title: t.preview, robots: { index: false, follow: false } };
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  let preview;
  let scalable;
  let overview;
  try {
    scalable = await getScalableContext((await params).id, true);
    if (!scalable) {
      preview = await getDraftPreview((await params).id);
      overview = await getLegacyImportOverview(preview.activeRevisionId);
    }
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.preview}</h1>
      <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.previewFailed}</p>
      <Link href="/admin" className="action-secondary">{t.back}</Link></section>;
  }
  if (scalable) return <AdminPagedQuestions key={scalable.revisionId} initial={scalable} />;
  if (!preview) return <p role="alert">{t.previewFailed}</p>;
  const { data, warnings } = preview;
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.preview}</h1><Link href={`/admin/bozze/${(await params).id}/modifica`} className="action-secondary">{editorIt.title}</Link><p role="status">{t.saved}</p>
    <h2 className="text-2xl font-bold">{data.quiz.title} · {data.edition.title}</h2>
    <p>{editorIt.selection}: {data.edition.settings.questionSelection === "all-questions" ? editorIt.allQuestions : editorIt.onePerSlot}</p>
    <Link href={`/admin/versioni/${preview.editionId}/revisioni`} className="action-secondary">{revisionsIt.title}</Link>
    {preview.audit.sourceRevisionId && <Link href={`/admin/revisioni/${preview.audit.sourceRevisionId}`} className="action-secondary">{revisionsIt.source}</Link>}
    <p>{overview?.active ? `Revisione pubblicata: ${overview.active.number} · ${overview.active.count} domande` : "Nessuna pubblicazione attiva."}</p>
    <p>{t.draft} {preview.revisionNumber} · {t.questions}: {data.questions.length}</p>
    {preview.audit.incrementalImports.at(-1) && <p>Ultimo lotto confermato: {preview.audit.incrementalImports.at(-1)?.count} domande aggiunte.</p>}
    <Link href={`/admin/importa?gruppo=${preview.editionId}`} className="action-secondary">Aggiungi altre domande</Link>
    {data.questions.some(q => q.metadata?.subtopic !== undefined) && <section aria-label="Sottoargomenti" className="rounded-xl border border-stone-300 p-4">
      <h3 className="font-semibold">Sottoargomenti</h3><ul>{importReport(data, false).subtopics.map(item => <li key={item.value}>{item.label}: {item.count} domande</li>)}</ul>
    </section>}
    {warnings.length ? <section className="space-y-3 rounded-xl border border-amber-700 p-4" aria-label={t.warning}>
      <h3 className="font-bold">{t.warning}</h3><ul>{warnings.map((issue, i) => <li key={i}><code>{issue.path}</code>: {issue.message}</li>)}</ul>
    </section> : <p>{t.ready}</p>}
    <AdminPublication id={(await params).id} version={preview.version} activeRevisionId={preview.activeRevisionId} />
    {data.filters.length > 0 && <section><h3 className="font-bold">{t.filters}</h3><ul>{data.filters.map((filter) => <li key={filter.key}>{filter.label}: {filter.values.map((value) => filter.key === "category" ? categoryLabel(value) : filter.key === "pronounVariant" && Object.hasOwn(PRONOUN_VARIANTS, value) ? PRONOUN_VARIANTS[value as keyof typeof PRONOUN_VARIANTS] : value).join(", ")}</li>)}</ul></section>}
    <dl><dt className="font-bold">{t.provenance}</dt><dd>{preview.origin === "file" ? t.file : t.paste}</dd>
      <dt className="font-bold">{t.fingerprint}</dt><dd className="break-all">{preview.fingerprint}</dd></dl>
    <AdminIncrementalAudit imports={preview.audit.incrementalImports} />
    <ol className="space-y-6">{data.questions.map((question, index) => <li key={question.id} className="rounded-xl border border-stone-300 bg-white p-5">
      <AdminPreviewQuestion question={splitQuestionData(question).publicQuestion} position={index + 1} />
      <dl className="mt-5 space-y-2"><dt className="font-bold">{t.answers}</dt><dd>{question.type === "multiple-choice" ? question.options.find((option) => option.id === question.correctOptionId)!.text : question.acceptedAnswers.join(" / ")}</dd>
        {question.explanation && <><dt className="font-bold">{t.explanation}</dt><dd>{question.explanation}</dd></>}
      </dl>
    </li>)}</ol>
    <Link href="/admin/importa" className="action-secondary">{t.title}</Link> <Link href="/admin" className="action-secondary">{t.back}</Link>
  </section>;
}
