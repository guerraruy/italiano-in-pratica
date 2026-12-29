import { NavigationLink } from "@/components/navigation-link";
import { pageAccount } from "@/lib/study/identity";
import { accountIt } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";
export async function AccountNavigation() {
  let account = null;
  try { account = await pageAccount(); } catch { /* Public practice remains usable during Auth outages. */ }
  const links = account ? [
    ...(account.status.role === "admin" ? [["/admin", adminIt.title]] : []), ["/account", accountIt.account],
  ] : [["/admin", adminIt.title], ["/account/accedi", accountIt.login], ["/registrati", accountIt.register]];
  return <>{links.map(([href, label]) => <NavigationLink key={href} href={href} prefetch={false}>{label}</NavigationLink>)}</>;
}
