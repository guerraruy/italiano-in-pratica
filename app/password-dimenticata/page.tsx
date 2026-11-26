import { PasswordRecovery } from "@/components/password-recovery";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
export const metadata = { title: t.title, robots: { index: false, follow: false } };
export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ esito?: string }> }) {
  return <section className="space-y-5"><h1 className="text-3xl font-bold">{t.title}</h1><p>{t.description}</p>
    {(await searchParams).esito === "errore" && <p role="alert">{t.invalid}</p>}<PasswordRecovery /></section>;
}
