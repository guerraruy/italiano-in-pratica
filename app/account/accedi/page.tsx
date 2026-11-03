import Link from "next/link";
import { LearnerSession } from "@/components/learner-session";
import { accountIt } from "@/lib/strings/account-it";
export const metadata = { title: accountIt.login, robots: { index: false, follow: false } };
export default function LearnerLoginPage() {
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.login}</h1>
    <p>{accountIt.optional}</p><LearnerSession />
    <div className="flex flex-wrap gap-3"><Link href="/registrati" className="action-secondary">{accountIt.register}</Link>
      <Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link></div></section>;
}
