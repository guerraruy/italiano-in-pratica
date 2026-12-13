import Link from "@/components/page-link";
import { LearnerSession } from "@/components/learner-session";
import { accountIt } from "@/lib/strings/account-it";
export const metadata = { title: accountIt.register, robots: { index: false, follow: false } };
export default function RegisterPage() {
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.register}</h1>
    <p>{accountIt.optional}</p><LearnerSession register />
    <Link href="/privacy" className="action-secondary">Informativa sulla privacy</Link>
    <div className="flex flex-wrap gap-3"><Link href="/account/accedi" className="action-secondary">{accountIt.login}</Link>
      <Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link></div></section>;
}
