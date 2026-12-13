"use client";
import { Spinner } from "@/components/loading-indicator";
import Link from "@/components/page-link";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { accountIt } from "@/lib/strings/account-it";
import { learnerCredentials, registrationInput } from "@/lib/auth/learner-validation";

export function LearnerSession({ register = false }: { register?: boolean }) {
  const router = useFeedbackRouter();
  const lock = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (error) feedback.current?.focus(); }, [error, fieldErrors]);
  function fail(message: string) { setError(message); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const raw = { email: String(data.get("email") ?? "").trim(), password: String(data.get("password") ?? ""),
      ...(register ? { confirmation: String(data.get("confirmation") ?? "") } : {}) };
    const parsed = (register ? registrationInput : learnerCredentials).safeParse(raw);
    setFieldErrors({});
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message;
      setFieldErrors(fields); fail(accountIt.invalid); return;
    }
    lock.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/auth/${register ? "signup" : "learner-login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        fail(response.status === 429 ? accountIt.limited : response.status === 401 ? accountIt.credentials : response.status === 400 ? accountIt.invalid : accountIt.unavailable);
        return;
      }
      form.reset(); router.replace(register ? "/verifica-email" : "/account"); router.refresh();
    } catch { fail(accountIt.unavailable); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form noValidate onSubmit={submit} aria-busy={busy} className="max-w-md space-y-5">
    {(register ? ["email", "password", "confirmation"] : ["email", "password"]).map(name => <div key={name} className="space-y-2">
      <label htmlFor={`learner-${name}`} className="block font-semibold">{accountIt[name as "email" | "password" | "confirmation"]}</label>
      <input id={`learner-${name}`} name={name} type={name === "email" ? "email" : "password"} required
        maxLength={name === "email" ? 254 : 1024} autoComplete={name === "email" ? "username" : register ? "new-password" : "current-password"}
        aria-invalid={Boolean(fieldErrors[name])} aria-describedby={[register && name === "password" ? "password-policy" : "", fieldErrors[name] ? `${name}-error` : ""].filter(Boolean).join(" ") || undefined}
        className="min-h-11 w-full rounded-lg border border-stone-500 bg-white px-3 py-3" />
      {register && name === "password" && <p id="password-policy" className="text-sm text-stone-700">{accountIt.policy}</p>}
      {fieldErrors[name] && <p id={`${name}-error`} className="text-red-800">{fieldErrors[name]}</p>}
    </div>)}
    <p ref={feedback} tabIndex={-1} role="alert" hidden={!error} className="text-red-800">{error}</p>
    <button type="submit" disabled={busy} className="action-primary">{busy && <Spinner />}{busy ? register ? accountIt.registering : accountIt.signingIn : register ? accountIt.register : accountIt.login}</button>
    {!register && <Link className="action-secondary" href="/password-dimenticata">Password dimenticata?</Link>}
  </form>;
}
