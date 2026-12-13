import { AdminIncrementalAudit } from "@/components/admin-incremental-audit";
import { editorIt } from "@/lib/strings/editor-it";
import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { getPublishedRevisionPreview } from "@/lib/admin/import";
import { AuthorizationError } from "@/lib/auth/authorization";
import { adminIt } from "@/lib/strings/admin-it";
import { revisionsIt as t } from "@/lib/strings/revisions-it";
import { importIt } from "@/lib/strings/import-it";
import { splitQuestionData } from "@/lib/validation/import-schema";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import { AdminCorrection } from "@/components/admin-correction";
import { categoryLabel } from "@/lib/catalog/catalog";
import { PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
import { AdminNativePublication } from "@/components/admin-native-publication";
export const dynamic = "force-dynamic";
export const metadata = { title: t.detail, robots: { index: false, follow: false } };
export default async function RevisionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let preview;
  let scalable;
  try {
    scalable = await getScalableContext(id, true);
    // Older publications without a storage generation use the existing preview.
    if (!scalable || (scalable.backend === "legacy" && scalable.generation === null)) {
      preview = await getPublishedRevisionPreview(id);
    }
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.detail}</h1><p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.failed}</p><Link href="/admin" className="action-secondary">{importIt.back}</Link></section>;
  }
  if (scalable && !preview) return <AdminPagedQuestions key={scalable.revisionId} initial={scalable} />;
  if (!preview) return <p role="alert">{t.failed}</p>;
  const { data, audit } = preview;
  const date = (value: string) => new Date(value).toLocaleString("it-IT", { timeZone: "Europe/Rome" });
  return <section className="space-y-6 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{t.detail} · {preview.revisionNumber}</h1>
    <h2 className="text-2xl font-bold">{data.quiz.title} · {data.edition.title}</h2>
    <p>{editorIt.selection}: {data.edition.settings.questionSelection === "all-questions" ? editorIt.allQuestions : editorIt.onePerSlot}</p>
    <p>{preview.activeRevisionId === id ? t.current : t.previous}</p><p>{t.immutable}</p>
    <Link href={`/admin/versioni/${preview.editionId}/revisioni`} className="action-secondary">{t.title}</Link>
    {scalable ? <AdminNativePublication context={scalable} /> : preview.activeRevisionId === id && <AdminCorrection id={id} />}
    <dl><dt className="font-bold">{t.created}</dt><dd>{date(audit.createdAt)}</dd>
      <dt className="font-bold">{t.published}</dt><dd>{audit.publishedAt ? date(audit.publishedAt) : t.unknown}</dd>
      <dt className="font-bold">{t.actor}</dt><dd>{audit.editedBy ?? t.unknown}</dd>
      <dt className="font-bold">{importIt.provenance}</dt><dd>{preview.origin === "file" ? importIt.file : preview.origin === "paste" ? importIt.paste : t.unknown}</dd>
      <dt className="font-bold">{importIt.fingerprint}</dt><dd className="break-all">{preview.fingerprint ?? t.unknown}</dd>
    </dl>
    {audit.sourceRevisionId && <Link href={`/admin/revisioni/${audit.sourceRevisionId}`} className="action-secondary">{t.source}</Link>}
    {data.filters.length > 0 && <section><h3 className="font-bold">{importIt.filters}</h3><ul>{data.filters.map(filter => <li key={filter.key}>{filter.label}: {filter.values.map(value => filter.key === "category" ? categoryLabel(value) : filter.key === "pronounVariant" && Object.hasOwn(PRONOUN_VARIANTS, value) ? PRONOUN_VARIANTS[value as keyof typeof PRONOUN_VARIANTS] : value).join(", ")}</li>)}</ul></section>}
    <p>{importIt.questions}: {data.questions.length}</p>
    <AdminIncrementalAudit imports={preview.audit.incrementalImports} />
    <ol className="space-y-6">{data.questions.map((question, index) => <li key={question.id} className="rounded-xl border border-stone-300 bg-white p-5">
      <AdminPreviewQuestion question={splitQuestionData(question).publicQuestion} position={index + 1} />
      <dl className="mt-5 space-y-2"><dt className="font-bold">{importIt.answers}</dt><dd>{question.type === "multiple-choice" ? question.options.find(option => option.id === question.correctOptionId)!.text : question.acceptedAnswers.join(" / ")}</dd>
        {question.explanation && <><dt className="font-bold">{importIt.explanation}</dt><dd>{question.explanation}</dd></>}
      </dl>
    </li>)}</ol>
    <Link href="/admin" className="action-secondary">{importIt.back}</Link>
  </section>;
}
