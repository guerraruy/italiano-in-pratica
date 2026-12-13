import Link from "@/components/page-link";
import { AdminSession } from "@/components/admin-session";
import { adminIt } from "@/lib/strings/admin-it";
import { it } from "@/lib/strings/it";

export const metadata = { title: adminIt.login, robots: { index: false, follow: false } };
export default function LoginPage() {
  return <section className="space-y-6">
    <h1 className="text-3xl font-bold text-primary-ink">{adminIt.login}</h1>
    <p>{adminIt.introduction}</p>
    <AdminSession />
    <Link href="/catalogo" className="action-secondary">{it.catalog.back}</Link>
  </section>;
}
