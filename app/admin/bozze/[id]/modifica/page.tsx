import Link from "next/link";
import { redirect } from "next/navigation";
import { getDraftPreview } from "@/lib/admin/import";
import { AuthorizationError } from "@/lib/auth/authorization";
import { AdminEditor } from "@/components/admin-editor";
import { editorIt as t } from "@/lib/strings/editor-it";
import { adminIt } from "@/lib/strings/admin-it";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let draft;
  let scalable;
  try {
    scalable = await getScalableContext(id);
    if (!scalable) draft = await getDraftPreview(id);
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.title}</h1><p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p><Link href="/admin" className="action-secondary">{adminIt.title}</Link></section>;
  }
  if (scalable) return <AdminPagedQuestions key={`${scalable.revisionId}:${scalable.generation}:${scalable.status}`} initial={scalable} />;
  if (!draft) return <p role="alert">{t.unavailable}</p>;
  return <section className="space-y-6 [overflow-wrap:anywhere]"><h1 className="text-3xl font-bold">{t.title}</h1>
    <h2 className="text-2xl font-bold">{draft.data.quiz.title} · {draft.data.edition.title}</h2>
    <AdminEditor id={id} version={draft.version} initial={draft.data} /></section>;
}
