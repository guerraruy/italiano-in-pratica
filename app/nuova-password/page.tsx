import { cookies } from "next/headers";
import Link from "@/components/page-link";
import { PasswordRecovery } from "@/components/password-recovery";
import { readRecoveryProof, RECOVERY_COOKIE } from "@/lib/auth/recovery-proof";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
export const dynamic = "force-dynamic";
export const metadata = { title: t.reset, robots: { index: false, follow: false } };
export default async function ResetPage() {
  const proof = readRecoveryProof((await cookies()).get(RECOVERY_COOKIE)?.value);
  return <section className="space-y-5"><h1 className="text-3xl font-bold">{t.reset}</h1>{proof ? <PasswordRecovery reset /> : <><p role="alert">{t.invalid}</p><Link href="/password-dimenticata" className="action-primary">{t.forgot}</Link></>}</section>;
}
