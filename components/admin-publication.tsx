"use client";
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { publicationIt as t } from "@/lib/strings/publication-it";
import { adminIt } from "@/lib/strings/admin-it";

type Issue = { path: string; message: string };
export function AdminPublication({ id, version, activeRevisionId }: { id: string; version: string; activeRevisionId: string | null }) {
  const router = useFeedbackRouter();
  const lock = useRef(false);
  const alert = useRef<HTMLDivElement>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Issue[]>([]);
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || lock.current) return;
    lock.current = true; setPending(true); setErrors([]);
    try {
      const response = await fetch(`/api/admin/drafts/${id}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version, activeRevisionId }) });
      const result = await response.json();
      if (response.ok && result.success) {
        router.push("/admin?pubblicato=1"); router.refresh();
        return;
      }
      setErrors(result.errors ?? [{ path: "$", message: response.status === 401 ? adminIt.expired : response.status === 403 ? adminIt.denied : t.unavailable }]);
    } catch { setErrors([{ path: "$", message: t.unavailable }]); }
    lock.current = false; setPending(false);
  }
  return <form onSubmit={publish} className="space-y-4 rounded-xl border border-primary p-4" aria-label={t.title}>
    <h2 className="text-xl font-bold">{t.title}</h2><p>{t.description}</p>
    {errors.length > 0 && <div ref={alert} role="alert" tabIndex={-1} className="space-y-2">
      <p>{t.failed}</p><ul>{errors.map((issue, i) => <li key={i}><code>{issue.path}</code>: {issue.message}</li>)}</ul>
    </div>}
    <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={confirmed} disabled={pending} onChange={(e) => setConfirmed(e.target.checked)} className="h-11 w-11 shrink-0" />{t.confirm}</label>
    <button type="submit" className="action-primary" disabled={!confirmed || pending}>{pending && <Spinner />}{pending ? t.pending : t.action}</button>
    {pending && <p role="status">{t.pending}</p>}
  </form>;
}
