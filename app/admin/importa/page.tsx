import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { AdminImport } from "@/components/admin-import";
import { importIt as t } from "@/lib/strings/import-it";
import { adminIt } from "@/lib/strings/admin-it";

export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function ImportPage() {
  try { await requireAdmin(); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <p role="alert">{error instanceof AuthorizationError && error.status === 403 ? adminIt.denied : adminIt.unavailable}</p>;
  }
  return <section className="space-y-6"><h1 className="text-3xl font-bold">{t.title}</h1><AdminImport />
    <Link href="/admin" className="action-secondary">{t.back}</Link></section>;
}
