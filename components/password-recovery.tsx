"use client";
import { Spinner } from "@/components/loading-indicator";
import Link from "@/components/page-link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
import { accountIt } from "@/lib/strings/account-it";
import { resetPasswordInput } from "@/lib/auth/learner-validation";
export function PasswordRecovery({ reset = false }: { reset?: boolean }) {
  const router = useFeedbackRouter(), lock = useRef(false), feedback = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  useEffect(() => { if (message) feedback.current?.focus(); }, [message]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (lock.current) return;
    const form = event.currentTarget, data = new FormData(form);
    const input = reset ? { password: String(data.get("password") ?? ""), confirmation: String(data.get("confirmation") ?? "") }
      : { email: String(data.get("email") ?? "").trim() };
    setInvalidFields([]);
    if (reset) {
      const parsed = resetPasswordInput.safeParse(input);
      if (!parsed.success) { setInvalidFields(parsed.error.issues.map(issue => String(issue.path[0]))); setMessage(parsed.error.issues[0]?.message ?? accountIt.invalid); return; }
    }
    lock.current = true; setBusy(true); setMessage("");
    try {
      const r = await fetch(`/api/auth/${reset ? "password-reset" : "recovery"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      if (!r.ok) { setMessage(reset && [400, 401].includes(r.status) ? t.invalid : r.status === 429 ? accountIt.limited : t.unavailable); return; }
      form.reset();
      if (reset) { router.replace("/account/accedi?password=aggiornata"); router.refresh(); }
      else setMessage(t.sent);
    } catch { setMessage(t.unavailable); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form onSubmit={submit} aria-busy={busy} className="max-w-md space-y-5">
    {(reset ? ["password", "confirmation"] : ["email"]).map(name => <div key={name} className="space-y-2">
      <label className="block font-semibold" htmlFor={`recovery-${name}`}>{name === "email" ? accountIt.email : name === "password" ? t.password : t.confirmation}</label>
      <input className="min-h-11 w-full rounded-lg border border-stone-500 bg-white px-3 py-3" id={`recovery-${name}`} name={name} type={name === "email" ? "email" : "password"} autoComplete={name === "email" ? "email" : "new-password"} required maxLength={name === "email" ? 254 : 1024} aria-invalid={invalidFields.includes(name)} aria-describedby={[reset ? "recovery-policy" : "", invalidFields.includes(name) ? "recovery-feedback" : ""].filter(Boolean).join(" ") || undefined} />
    </div>)}
    {reset && <p id="recovery-policy">{t.policy}</p>}
    <p id="recovery-feedback" ref={feedback} tabIndex={-1} role="status" aria-live="polite" hidden={!message}>{message}</p>
    <button className="action-primary" disabled={busy}>{busy && <Spinner />}{busy ? reset ? t.saving : t.sending : reset ? t.save : t.send}</button>
    <Link className="action-secondary" href={reset ? "/password-dimenticata" : "/account/accedi"}>{reset ? t.forgot : t.back}</Link>
  </form>;
}
