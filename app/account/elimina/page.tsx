import Link from "@/components/page-link";
import { cookies } from "next/headers";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { ERASURE_COOKIE, readReceipt } from "@/lib/privacy/receipt";
import { privacyIt as t } from "@/lib/strings/privacy-it";
import { AccountErasure } from "@/components/account-erasure";
export const metadata = { title: t.erase, robots: { index: false, follow: false } };
export default async function ErasurePage() {
  let allowed = false, resume = false, unavailable = false;
  try {
    const receipt = readReceipt((await cookies()).get(ERASURE_COOKIE)?.value);
    const account = await getCurrentAccount();
    allowed = account?.status.role === "student";
    resume = Boolean(receipt && (!account || (allowed && receipt.userId === account.user.id)));
  } catch { unavailable = true; }
  return <section className="space-y-6">
    <h1 className="text-3xl font-bold text-primary-ink">{t.erase}</h1>
    <p className="max-w-2xl rounded-lg border-2 border-red-800 p-4 font-semibold">{t.warning}</p>
    <p className="max-w-2xl">{t.retained}</p>
    {allowed || resume ? <AccountErasure resume={resume} /> : <p role="alert">{unavailable ? t.unavailable : t.denied}</p>}
    <p>Se non puoi accedere o verificare la tua identità, scrivi a <a href={`mailto:${t.email}`} className="inline-flex min-h-11 items-center break-all underline">{t.email}</a>.</p>
    <div className="flex flex-wrap gap-3"><Link href="/account" className="action-secondary">Torna al mio account</Link>
      <Link href="/privacy" className="action-secondary">{t.title}</Link></div>
  </section>;
}
