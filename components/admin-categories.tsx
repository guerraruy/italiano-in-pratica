"use client";
import { Spinner } from "@/components/loading-indicator";
import { useRef, useState } from "react";
import { categoryInputSchema, type CategoryDisplay } from "@/lib/categories/display";
import { categoryDisplayIt as t } from "@/lib/strings/category-display-it";
import { abuseIt } from "@/lib/strings/abuse-it";

function CategoryForm({ initial }: { initial: CategoryDisplay }) {
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [version, setVersion] = useState(initial.version);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const titleId = `category-title-${encodeURIComponent(initial.id)}`;
  return <form aria-label={initial.id} className="min-w-0 space-y-3 rounded-xl border border-stone-300 bg-white p-4" aria-busy={busy}
    onSubmit={async event => {
      event.preventDefault();
      if (lock.current) return;
      setError(""); setMessage("");
      const parsed = categoryInputSchema.safeParse({ id: initial.id, title, description, version });
      if (!parsed.success) { setError(t.invalid); return; }
      lock.current = true; setBusy(true);
      try {
        const response = await fetch("/api/admin/categories", { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
        if (!response.ok) {
          setError(response.status === 409 ? t.conflict : response.status === 401 || response.status === 403 ? t.denied : response.status === 400 ? t.invalid : response.status === 429 ? abuseIt.limited : t.uncertain);
          return;
        }
        const result = categoryInputSchema.safeParse(await response.json());
        if (!result.success || result.data.id !== initial.id || !result.data.version) throw new Error();
        setVersion(result.data.version); setTitle(result.data.title); setDescription(result.data.description); setMessage(t.success);
      } catch { setError(t.uncertain); }
      finally { lock.current = false; setBusy(false); }
    }}>
    <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{initial.title}</h2>
    <p className="[overflow-wrap:anywhere]"><strong>{t.id}:</strong> <code>{initial.id}</code></p>
    <p id={`${titleId}-help`} className="text-sm text-stone-600">{t.help}</p>
    <label className="flex flex-col gap-2" htmlFor={titleId}>{t.publicTitle}
      <input id={titleId} value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} disabled={busy}
        aria-describedby={`${titleId}-help`} className="min-h-11 w-full min-w-0 rounded-lg border border-stone-500 px-3 text-base" />
    </label>
    <label className="flex flex-col gap-2" htmlFor={`${titleId}-description`}>{t.description}
      <textarea id={`${titleId}-description`} value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} disabled={busy}
        aria-describedby={`${titleId}-help`} rows={3} className="w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base" />
    </label>
    <button className="action-primary" disabled={busy}>{busy && <Spinner />}{busy ? t.saving : t.save}</button>
    <p role="status" className="text-primary-ink">{message}</p>
    {error && <p role="alert" className="text-red-800">{error}</p>}
  </form>;
}
export function AdminCategories({ initial }: { initial: CategoryDisplay[] }) {
  return <div className="grid items-start gap-4 md:grid-cols-2">{initial.length ? initial.map(category => <CategoryForm key={category.id} initial={category} />) : <p>{t.empty}</p>}</div>;
}
