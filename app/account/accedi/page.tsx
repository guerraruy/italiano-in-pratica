import Link from "@/components/page-link";
import { LearnerSession } from "@/components/learner-session";
import { recoveryIt } from "@/lib/strings/recovery-it";
import { accountIt } from "@/lib/strings/account-it";
export const metadata = { title: accountIt.login, robots: { index: false, follow: false } };
export default async function LearnerLoginPage({ searchParams }: { searchParams: Promise<{ password?: string }> }) {
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.login}</h1>
    {(await searchParams).password === "aggiornata" && <p role="status">{recoveryIt.success}</p>}
    <p>{accountIt.optional}</p><LearnerSession />
    <div className="flex flex-wrap gap-3"><Link href="/registrati" className="action-secondary">{accountIt.register}</Link>
      <Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link></div></section>;
}
