"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Spinner } from "@/components/loading-indicator";
import { categoryInputSchema, type CategoryDisplay } from "@/lib/categories/display";
import { abuseIt } from "@/lib/strings/abuse-it";
import { categoryDisplayIt as t } from "@/lib/strings/category-display-it";
import { flushSync } from "react-dom";
import { adminPanel, normalizeAdminSearch } from "./admin-panel";
import { useAdminUnsaved } from "./use-admin-unsaved";

const columns = "md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto]";
const collator = new Intl.Collator("it-IT", { sensitivity: "base" });
const field = "min-h-11 w-full min-w-0 rounded-lg border border-slate-400 px-3 py-2 text-base";

function CategoryEditor({ category, onClose, onSave }: {
  category: CategoryDisplay;
  onClose: () => void;
  onSave: (updated: CategoryDisplay) => void;
}) {
  const [title, setTitle] = useState(category.title);
  const [description, setDescription] = useState(category.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const dirty = title !== category.title || description !== category.description;
  const [discard, setDiscard] = useState<{ resume?: () => void } | null>(null);
  const safeAction = useRef<HTMLButtonElement>(null);
  useAdminUnsaved(dirty || busy, {
    busy,
    requestDiscard: resume => setDiscard(current => current ?? { resume }),
  });

  useLayoutEffect(() => {
    if (discard) safeAction.current?.focus();
    else titleField.current?.focus();
  }, [discard]);

  useEffect(() => {
    dialog.current?.showModal();
    titleField.current?.focus();
  }, []);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);

  function dismiss() {
    if (lock.current) return;
    if (discard) return setDiscard(null);
    if (dirty) return setDiscard({});
    dialog.current?.close();
    onClose();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || discard) return;
    setError("");
    const parsed = categoryInputSchema.safeParse({ id: category.id, title, description, version: category.version });
    if (!parsed.success) { setError(t.invalid); return; }
    lock.current = true;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/categories", { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      if (!response.ok) {
        setError(response.status === 409 ? t.conflict : response.status === 401 || response.status === 403 ? t.denied : response.status === 400 ? t.invalid : response.status === 429 ? abuseIt.limited : t.uncertain);
        return;
      }
      const result = categoryInputSchema.safeParse(await response.json());
      if (!result.success || result.data.id !== category.id || !result.data.version) throw new Error();
      dialog.current?.close();
      onSave(result.data);
    } catch { setError(t.uncertain); }
    finally { lock.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} aria-labelledby="category-editor-heading"
    className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-900/50 sm:p-6"
    aria-describedby={discard ? "category-discard-description" : undefined}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
    }}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    {discard ? <>
      <h2 id="category-editor-heading" className="text-xl font-semibold">Modifiche non salvate</h2>
      <p id="category-discard-description" className="mt-3 text-slate-700">Se chiudi questa finestra, perderai le modifiche apportate.</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <button ref={safeAction} type="button" className="action-secondary px-3 py-2" onClick={() => setDiscard(null)}>
          Continua a modificare
        </button>
        <button type="button" className="min-h-11 rounded-lg bg-red-700 px-3 py-2 font-semibold text-white hover:bg-red-800"
          onClick={() => {
            dialog.current?.close();
            // Remove the guard before replaying a canceled link or history traversal.
            flushSync(onClose);
            discard.resume?.();
          }}>Scarta modifiche</button>
      </div>
    </> : <>
      <h2 id="category-editor-heading" className="text-xl font-semibold">{t.editTitle}</h2>
      <form className="mt-4 space-y-4" aria-busy={busy} noValidate onSubmit={save}>
        <div>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
            <label htmlFor="category-public-title" className="font-semibold">{t.publicTitle}</label>
            <span id="category-title-count" className="text-sm text-slate-600">{title.length} / 200 caratteri</span>
          </div>
          <input ref={titleField} id="category-public-title" className={field} value={title} required maxLength={200} disabled={busy}
            aria-describedby="category-title-count" onChange={event => setTitle(event.target.value)} />
        </div>
        <div>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
            <label htmlFor="category-public-description" className="font-semibold">{t.description}</label>
            <span id="category-description-count" className="text-sm text-slate-600">{description.length} / 1000 caratteri</span>
          </div>
          <textarea id="category-public-description" className={field} value={description} rows={4} maxLength={1000} disabled={busy}
            aria-describedby="category-description-count category-description-help" onChange={event => setDescription(event.target.value)} />
          <p id="category-description-help" className="text-sm text-slate-600">Facoltativa. Lasciala vuota per non mostrarla.</p>
        </div>
        <details className="text-slate-600">
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{t.details}</summary>
          <p className="wrap-anywhere">{t.id} <code>{category.id}</code></p>
        </details>
        {error && <p ref={alert} tabIndex={-1} role="alert" className="text-red-800">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
          <button type="button" className="action-secondary px-3 py-2" disabled={busy} onClick={dismiss}>{t.cancel}</button>
          <button className="action-primary px-3 py-2" disabled={busy}>{busy && <Spinner />}{busy ? t.saving : t.save}</button>
        </div>
      </form>
    </>}
  </dialog>;
}

export function AdminCategories({ initial }: { initial: CategoryDisplay[] }) {
  const [categories, setCategories] = useState(initial);
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [editing, setEditing] = useState<CategoryDisplay | null>(null);
  const [message, setMessage] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    if (editing || !opener.current) return;
    const target = opener.current.isConnected ? opener.current : search.current;
    target?.focus();
    opener.current = null;
  }, [editing]);

  const words = normalizeAdminSearch(query).split(" ");
  function matches(category: CategoryDisplay) {
    const text = normalizeAdminSearch([category.title, category.description, category.id].join(" "));
    return words.every(word => text.includes(word));
  }
  const found = categories.filter(matches).sort((a, b) => collator.compare(a.title, b.title));
  const undescribed = found.filter(category => !category.description);
  const shown = missingOnly ? undescribed : found;

  return <section aria-label={t.title} className={adminPanel}>
    <div className="flex flex-col justify-between gap-3 p-3 sm:flex-row sm:items-center sm:px-5">
      <label className="relative flex min-w-0 items-center sm:w-1/2 sm:max-w-md">
        <span className="sr-only">{t.search}</span>
        <svg aria-hidden="true" className="pointer-events-none absolute left-3 text-slate-500" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6"/></svg>
        <input ref={search} type="search" value={query} placeholder={t.search}
          className="min-h-11 w-full rounded-lg border border-slate-400 pr-2 pl-10 text-base placeholder:text-slate-500"
          onChange={event => setQuery(event.target.value)} />
      </label>
      <div role="group" aria-label={t.filters} className="flex rounded-xl bg-slate-100 p-1">
        {[false, true].map(mode => <button key={String(mode)} type="button" aria-pressed={missingOnly === mode}
          onClick={() => setMissingOnly(mode)}
          className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-base font-semibold text-slate-600 aria-pressed:bg-white aria-pressed:text-primary-ink aria-pressed:shadow-sm sm:flex-none sm:px-3 sm:whitespace-nowrap">
          {mode ? t.undescribed : t.all} <span className="rounded-md bg-slate-100 px-1.5 text-sm">{mode ? undescribed.length : found.length}</span>
        </button>)}
      </div>
    </div>
    <span className="sr-only" aria-live="polite">{shown.length === 1 ? "Una categoria" : `${shown.length} categorie`}</span>
    <p role="status" className={message ? "border-t border-slate-200 px-4 py-2 text-primary-ink" : "sr-only"}>{message}</p>
    {shown.length ? <>
      <div aria-hidden="true" className={`hidden items-center gap-4 border-y border-slate-200 bg-slate-50 px-5 py-2 text-[15px] font-semibold text-slate-600 md:grid ${columns}`}>
        <span>{t.category}</span><span>{t.description}</span><span className="min-w-24 text-right">{t.actions}</span>
      </div>
      <ul className="divide-y divide-slate-200 border-t border-slate-200 md:border-t-0">{shown.map(category => <li key={category.id}
        className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 hover:bg-slate-50 sm:px-5 md:gap-x-4 ${columns}`}>
        <h2 className="text-lg leading-tight font-semibold wrap-anywhere">{category.title}</h2>
        <p className="col-start-1 row-start-2 truncate text-slate-600 md:col-start-2 md:row-start-1">
          {category.description || <span className="italic">{t.noDescription}</span>}
        </p>
        <button type="button" aria-label={`${t.edit} · ${category.title}`}
          className="col-start-2 row-span-2 row-start-1 inline-flex min-h-11 items-center gap-1.5 justify-self-end rounded-lg px-2 font-semibold text-primary-ink hover:bg-primary-soft md:col-start-3 md:row-span-1 md:min-w-24"
          onClick={event => { opener.current = event.currentTarget; setMessage(""); setEditing(category); }}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m13 6 5 5M4 15 15 4a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20H4Z"/>
          </svg>
          {t.edit}
        </button>
      </li>)}</ul>
    </> : <div className="border-t border-slate-200 px-4 py-6 text-center">
      <p>{categories.length ? t.noMatches : t.empty}</p>
      {(query || missingOnly) && <button type="button" className="min-h-11 font-semibold text-primary-ink"
        onClick={() => { setQuery(""); setMissingOnly(false); search.current?.focus(); }}>{t.clear}</button>}
    </div>}
    {editing && <CategoryEditor category={editing} onClose={() => setEditing(null)} onSave={updated => {
      setCategories(current => current.map(category => category.id === updated.id ? updated : category));
      setMessage(matches(updated) && (!missingOnly || !updated.description) ? t.success : `${t.success} ${t.hiddenAfterSave}`);
      setEditing(null);
    }} />}
  </section>;
}
