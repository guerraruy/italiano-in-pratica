import Link from "next/link";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { accountIt } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";
export async function AccountNavigation() {
  let account = null;
  try { account = await getCurrentAccount(); } catch { /* Public practice remains usable during Auth outages. */ }
  const links = account ? [
    ...(account.status.role === "admin" ? [["/admin", adminIt.title]] : []), ["/account", accountIt.account],
  ] : [["/admin", adminIt.title], ["/account/accedi", accountIt.login], ["/registrati", accountIt.register]];
  return <>{links.map(([href, label]) => <Link key={href} href={href} prefetch={false} className="nav-link inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-stone-700">{label}</Link>)}</>;
}
