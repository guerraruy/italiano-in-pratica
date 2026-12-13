import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { AdminStudents } from "@/components/admin-students";
import { listStudents } from "@/lib/admin/account-approval";
import { AuthorizationError } from "@/lib/auth/authorization";
import { approvalIt as t } from "@/lib/strings/account-approval-it";
export const dynamic = "force-dynamic";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function StudentsPage() {
  let initial;
  try { initial = await listStudents({}); }
  catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) redirect("/accedi");
    return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1>
      <p role="alert">{error instanceof AuthorizationError ? error.message : t.unavailable}</p>
      <Link className="action-secondary" href="/admin">{t.back}</Link></section>;
  }
  return <section className="space-y-6"><Link href="/admin" className="action-secondary">{t.back}</Link>
    <h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1><p>{t.description}</p><AdminStudents initial={initial} /></section>;
}
