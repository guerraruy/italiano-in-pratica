import { AdminCoverageExport } from "@/components/admin-coverage-export";
import { redirect } from "next/navigation";
import { AdminIncremental } from "@/components/admin-incremental";
import { getEditionLifecycle } from "@/lib/admin/edition-lifecycle";
import { AuthorizationError } from "@/lib/auth/authorization";
import { incrementalIt as t } from "@/lib/strings/incremental-it";
import { adminIt } from "@/lib/strings/admin-it";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function IncrementalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let group;
  try { group = await getEditionLifecycle(id); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : t.unavailable}</p>;
  }
  return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.action}</h1><AdminCoverageExport id={id} category={group.category} /><AdminIncremental id={id} /></section>;
}
