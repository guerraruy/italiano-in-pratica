import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { accountIt } from "@/lib/strings/account-it";
import { AccountHeader, AccountPanel, PracticeLink } from "./account-panel";

export const metadata = { title: accountIt.account, robots: { index: false, follow: false } };

// Only pass the masked address to the view, including in the server component tree.
function maskEmail(email?: string) {
  const match = /^([^@\s]+)@([^@\s]+)$/u.exec(email ?? "");
  if (!match) return undefined;
  const local = Array.from(match[1]);
  return { local: (local.length > 1 ? local[0] : "") + "••••", domain: match[2] };
}

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ verifica?: string }> }) {
  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return <section className="mx-auto max-w-[780px] space-y-5">
      <AccountHeader />
      <p role="alert">{accountIt.unavailable}</p>
      <PracticeLink />
    </section>;
  }
  if (!account) redirect("/account/accedi");
  const verified = account.status.email_verified && Boolean(account.user.email_confirmed_at);
  return <section className="mx-auto max-w-[780px] space-y-5">
    <AccountHeader />
    {verified && (await searchParams).verifica === "ok" && <p role="status">{accountIt.verified}</p>}
    <AccountPanel role={account.status.role} maskedEmail={maskEmail(account.user.email)}
      state={verified ? account.status.approval_status : "unverified"} />
  </section>;
}
