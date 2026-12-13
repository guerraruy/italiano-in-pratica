"use client";
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { privacyIt as t } from "@/lib/strings/privacy-it";
export function AccountErasure({ resume = false }: { resume?: boolean }) {
  const router = useFeedbackRouter();
  const [prepared, setPrepared] = useState(resume);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) feedback.current?.focus(); }, [error]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const input = new FormData(form);
    if (input.get("confirmation") !== "ELIMINA" || (!prepared && !input.get("password"))) { setError(t.invalid); return; }
    lock.current = true; setBusy(true); setError("");
    try {
      const send = async (body: Record<string, string>) => {
        const response = await fetch("/api/account/erase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (response.status === 401 && body.action === "complete") {
          // The operation receipt may expire/disappear while this page is open.
          // Restore the fresh-password path instead of trapping the form in resume.
          setPrepared(false);
          throw new Error(t.expired);
        }
        if (!response.ok) throw new Error(response.status === 401 ? t.credentials : response.status === 429 ? "Troppi tentativi. Riprova più tardi." : t.unavailable);
        return response.json();
      };
      if (!prepared) {
        const result = await send({ action: "prepare", password: String(input.get("password")), confirmation: "ELIMINA" });
        if (result.prepared !== true) throw new Error(t.unavailable);
        setPrepared(true); form.reset();
      }
      const result = await send({ action: "complete", confirmation: "ELIMINA" });
      if (result.ok !== true) throw new Error(t.unavailable);
      form.reset(); router.replace("/account/eliminato"); router.refresh();
    } catch (failure) { setError(failure instanceof Error && [t.credentials, t.expired, t.unavailable, "Troppi tentativi. Riprova più tardi."].includes(failure.message) ? failure.message : t.unavailable); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form noValidate onSubmit={submit} aria-busy={busy} className="max-w-md space-y-5">
    {!prepared && <div className="space-y-2"><label htmlFor="erase-password" className="block font-semibold">{t.password}</label>
      <input id="erase-password" name="password" type="password" required maxLength={1024} autoComplete="current-password" aria-describedby={error ? "erasure-error" : undefined} className="min-h-11 w-full rounded-lg border border-stone-500 px-3 py-3" /></div>}
    {prepared && <p role="status">La richiesta è stata autorizzata. La cronologia è bloccata fino al completamento. Riprendi entro 15 minuti oppure accedi e conferma nuovamente.</p>}
    <div className="space-y-2"><label htmlFor="erase-confirmation" className="block font-semibold">{t.confirmation}</label>
      <input id="erase-confirmation" name="confirmation" required maxLength={7} autoComplete="off" spellCheck={false} aria-describedby={error ? "erasure-error" : undefined} className="min-h-11 w-full rounded-lg border border-stone-500 px-3 py-3" /></div>
    <p id="erasure-error" ref={feedback} role="alert" tabIndex={-1} hidden={!error} className="text-red-800">{error}</p>
    <button className="action-primary border-2 border-red-800" disabled={busy}>{busy && <Spinner />}{busy ? t.busy : prepared ? t.resume : t.submit}</button>
  </form>;
}
