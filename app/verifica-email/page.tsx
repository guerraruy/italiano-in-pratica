import Link from "@/components/page-link";
import { accountIt } from "@/lib/strings/account-it";
export const metadata = { title: accountIt.verify, robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ esito?: string }> }) {
  const failed = (await searchParams).esito === "errore";
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.verify}</h1>
    <p role={failed ? "alert" : "status"}>{failed ? accountIt.invalidLink : accountIt.instructions}</p>
    <div className="flex flex-wrap gap-3"><Link href="/account/accedi" className="action-secondary">{accountIt.login}</Link>
      <Link href="/registrati" className="action-secondary">{accountIt.register}</Link>
      <Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link></div></section>;
}
