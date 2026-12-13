"use client";
import { Spinner } from "@/components/loading-indicator";
import Link from "@/components/page-link";
import { abuseIt } from "@/lib/strings/abuse-it";

import { useState, type FormEvent, type ReactNode } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { adminIt } from "@/lib/strings/admin-it";

export function AdminSession({ logout = false, destination, logoutIcon }: { logout?: boolean; destination?: string; logoutIcon?: ReactNode }) {
  const router = useFeedbackRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/auth/${logout ? "logout" : "login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(logout ? {} : { email: String(data.get("email") ?? "").trim(), password: data.get("password") }),
      });
      if (!response.ok) {
        // Never display arbitrary provider/network response bodies.
        setError(response.status === 429 ? abuseIt.limited : logout ? adminIt.signOutFailed : response.status === 403 ? adminIt.denied : response.status === 401 ? adminIt.credentials : response.status === 400 ? adminIt.invalid : adminIt.unavailable);
        return;
      }
      form.reset();
      router.replace(destination ?? (logout ? "/accedi" : "/admin"));
      router.refresh();
    } catch { setError(logout ? adminIt.signOutFailed : adminIt.unavailable); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className={logoutIcon ? "flex max-w-md flex-wrap items-center justify-end gap-3" : "max-w-md space-y-5"} aria-busy={busy}>
      {!logout && <>
        <div className="space-y-2">
          <label htmlFor="admin-email" className="block font-semibold">{adminIt.email}</label>
          <input id="admin-email" name="email" type="email" required maxLength={254} autoComplete="username" className="min-h-11 w-full rounded-lg border border-stone-500 bg-white px-3 py-3" />
        </div>
        <div className="space-y-2">
          <label htmlFor="admin-password" className="block font-semibold">{adminIt.password}</label>
          <input id="admin-password" name="password" type="password" required maxLength={1024} autoComplete="current-password" className="min-h-11 w-full rounded-lg border border-stone-500 bg-white px-3 py-3" />
        </div>
      </>}
      <p role="alert" hidden={!error} className="text-red-800">{error}</p>
      <button type="submit" disabled={busy} className={logoutIcon ? "action-secondary gap-2 px-3.5 py-2 text-slate-700" : logout ? "action-secondary" : "action-primary"}>
        {busy ? <Spinner /> : logout && logoutIcon}{busy ? logout ? adminIt.signingOut : adminIt.signingIn : logout ? adminIt.signOut : adminIt.signIn}
      </button>
      {!logout && <Link className="action-secondary" href="/password-dimenticata">Password dimenticata?</Link>}
    </form>
  );
}
