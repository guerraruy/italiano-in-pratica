import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { AdminSession } from "@/components/admin-session";
import { HistoryNavigation } from "@/components/history";
import { accountIt } from "@/lib/strings/account-it";
export const metadata = { title: accountIt.account, robots: { index: false, follow: false } };
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ verifica?: string }> }) {
  let account;
  try { account = await getCurrentAccount(); }
  catch { return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.account}</h1>
    <p role="alert">{accountIt.unavailable}</p><AdminSession logout destination="/account/accedi" />
    <Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link></section>; }
  if (!account) redirect("/account/accedi");
  const verified = account.status.email_verified && Boolean(account.user.email_confirmed_at);
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{accountIt.account}</h1>
    {verified && (await searchParams).verifica === "ok" && <p role="status">{accountIt.verified}</p>}
    <p role="status">{verified ? accountIt.status[account.status.approval_status] : accountIt.unverified}</p>
    <div className="flex flex-wrap gap-3"><Link href="/catalogo" className="action-secondary">{accountIt.practice}</Link>
      {account.status.role === "admin" && <Link href="/admin" className="action-secondary">Amministrazione</Link>}</div>
    {verified && account.status.role === "student" && account.status.approval_status === "approved" && <HistoryNavigation />}
    <div className="flex flex-wrap gap-3"><Link href="/privacy" className="action-secondary">Informativa sulla privacy</Link>
      {account.status.role === "student" && <Link href="/account/elimina" prefetch={false} className="action-secondary border-2 border-red-800">Elimina il mio account</Link>}</div>
    <AdminSession logout destination="/account/accedi" /></section>;
}
