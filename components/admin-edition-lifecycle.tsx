"use client";
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { editionLifecycleIt as t } from "@/lib/strings/edition-lifecycle-it";
import { adminIt } from "@/lib/strings/admin-it";

type Props = { id: string; number: number; visibility: "published" | "unpublished" | "archived"; displayName?: string | null; version: string; activeRevisionId: string | null };
export function AdminEditionLifecycle({ id, number, visibility, version, activeRevisionId, displayName }: Props) {
  const router = useFeedbackRouter();
  const lock = useRef(false);
  const copyOperation = useRef<string | null>(null);
  const copyStorageKey = `iip-group-copy:${id}:${version}`;
  function resetCopyIntent() {
    copyOperation.current = null;
    try { sessionStorage.removeItem(copyStorageKey); } catch { /* Optional recovery storage. */ }
  }
  const alert = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [copyConfirmed, setCopyConfirmed] = useState(false);
  const [visibilityConfirmed, setVisibilityConfirmed] = useState(false);
  const [errors, setErrors] = useState<{ path: string; message: string }[]>([]);
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  async function submit(operation: "copy" | "unpublish" | "archive" | "rename", form?: HTMLFormElement) {
    if (lock.current || (operation === "rename" ? false : operation === "copy" ? !copyConfirmed : !visibilityConfirmed)) return;
    if (operation === "copy" && !copyOperation.current) {
      try { copyOperation.current = sessionStorage.getItem(copyStorageKey); } catch { /* Optional recovery storage. */ }
      copyOperation.current ??= crypto.randomUUID();
      try { sessionStorage.setItem(copyStorageKey, copyOperation.current); } catch { /* Keep the in-memory retry identity. */ }
    }
    const fields = form ? new FormData(form) : null;
    lock.current = true; setPending(true); setErrors([]);
    try {
      const response = await fetch(`/api/admin/editions/${id}/lifecycle`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, version, activeRevisionId, ...(operation === "copy" ? { operationId: copyOperation.current } : {}), ...(operation === "rename" ? { title: fields?.get("title") } : fields ? { number: Number(fields.get("number")), title: fields.get("title") } : {}) }),
      });
      const result = await response.json();
      if (response.ok && result.success) {
        router.push(operation === "copy" ? `/admin/bozze/${result.id}` : operation === "rename" ? "/admin?nome=1" : "/admin?gestione=1"); router.refresh(); return;
      }
      setErrors(result.errors ?? [{ path: "$", message: response.status === 401 ? adminIt.expired : response.status === 403 ? adminIt.denied : t.unavailable }]);
    } catch { setErrors([{ path: "$", message: t.unavailable }]); }
    lock.current = false; setPending(false);
  }
  return <div className="space-y-6">
    {errors.length > 0 && <div ref={alert} role="alert" tabIndex={-1}><ul>{errors.map((issue, i) => <li key={i}><code>{issue.path}</code>: {issue.message}</li>)}</ul></div>}
    {pending && <p role="status"><Spinner />{t.pending}</p>}
    <form aria-label={t.groupName} className="space-y-4 rounded-xl border border-stone-300 p-4" onSubmit={(event) => { event.preventDefault(); void submit("rename", event.currentTarget); }}>
      <h2 className="text-xl font-bold">{t.groupName}</h2>
      <p>{t.nameHelp}</p>
      <label className="block space-y-2"><span>{t.publicName}</span><input className="min-h-12 w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base" name="title" required maxLength={200} defaultValue={displayName ?? ""} disabled={pending} /></label>
      <button type="submit" className="action-primary" disabled={pending}>{t.saveName}</button>
    </form>
    {activeRevisionId ? <form aria-label={t.copy} onChange={(event) => { if (event.target instanceof HTMLInputElement && event.target.name) resetCopyIntent(); }} className="space-y-4 rounded-xl border border-stone-300 p-4" onSubmit={(event) => { event.preventDefault(); void submit("copy", event.currentTarget); }}>
      <h2 className="text-xl font-bold">{t.copy}</h2><p>{t.description}</p>
      <label className="block space-y-2"><span>{t.number}</span><input className="min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3 text-base" name="number" type="number" min={1} max={2147483647} required defaultValue={Math.min(number + 1, 2147483647)} disabled={pending} /></label>
      <label className="block space-y-2"><span>{t.name}</span><input className="min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3 text-base" name="title" maxLength={200} required defaultValue={`Gruppo ${Math.min(number + 1, 2147483647)}`} disabled={pending} /></label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" className="h-11 w-11 shrink-0" checked={copyConfirmed} disabled={pending} onChange={(e) => setCopyConfirmed(e.target.checked)} />{t.confirmCopy}</label>
      <button className="action-primary" type="submit" disabled={pending || !copyConfirmed}>{t.copy}</button>
    </form> : <p>{t.noSource}</p>}
    <section className="space-y-4 rounded-xl border border-stone-300 p-4" aria-label={t.archive}>
      <p>{t.visibilityHelp}</p>
      {visibility !== "archived" && <>
        <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" className="h-11 w-11 shrink-0" checked={visibilityConfirmed} disabled={pending} onChange={(e) => setVisibilityConfirmed(e.target.checked)} />{t.confirmVisibility}</label>
        <div className="flex flex-wrap gap-3">
          {visibility === "published" && <button type="button" className="action-secondary" disabled={pending || !visibilityConfirmed} onClick={() => void submit("unpublish")}>{t.unpublish}</button>}
          <button type="button" className="action-secondary" disabled={pending || !visibilityConfirmed} onClick={() => void submit("archive")}>{t.archive}</button>
        </div>
      </>}
    </section>
  </div>;
}
