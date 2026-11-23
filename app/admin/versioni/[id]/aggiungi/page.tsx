import { AdminGroupCoverageExport } from "@/components/admin-group-coverage-export";
import { redirect } from "next/navigation";
import { AdminIncremental } from "@/components/admin-incremental";
import { getEditionLifecycle } from "@/lib/admin/edition-lifecycle";
import { AuthorizationError } from "@/lib/auth/authorization";
import { incrementalIt as t } from "@/lib/strings/incremental-it";
import { adminIt } from "@/lib/strings/admin-it";
import { getGroupWorkingSource } from "@/lib/admin/incremental";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function IncrementalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let group;
  let scalable;
  try {
    const source = await getGroupWorkingSource(id);
    scalable = await getScalableContext(source.revisionId);
    if (!scalable) group = await getEditionLifecycle(id);
  }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p>;
  }
  if (scalable) return <section className="min-w-0 space-y-6"><AdminGroupCoverageExport id={id} /><AdminPagedQuestions key={`${scalable.revisionId}:${scalable.generation}:${scalable.status}`} initial={scalable} /></section>;
  if (!group) return <p role="alert">{t.unavailable}</p>;
  return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.action}</h1><AdminGroupCoverageExport id={id} /><AdminIncremental id={id} /></section>;
}
