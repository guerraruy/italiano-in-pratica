"use client";
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import type { GroupDeletionPreview } from "@/lib/admin/group-deletion";
import { groupDisplayName } from "@/lib/catalog/catalog";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { groupDeletionIt as t } from "@/lib/strings/group-deletion-it";

const destructive = "inline-flex min-h-11 items-center justify-center rounded-lg bg-red-700 px-4 py-3 font-semibold text-white hover:bg-red-800 disabled:opacity-50";
export function AdminGroupDeletion({ id }: { id: string }) {
  const router = useFeedbackRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const busy = useRef(false);
  const [preview, setPreview] = useState<GroupDeletionPreview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  async function open() {
    if (busy.current) return;
    busy.current = true; setLoading(true); setPreview(null); setError(""); setConfirmation("");
    dialog.current?.showModal(); title.current?.focus();
    try {
      const response = await fetch(`/api/admin/editions/${id}/deletion`, { cache: "no-store" });
      const result = await response.json();
      if (response.ok && result.id === id) setPreview(result);
      else setError(result.errors?.[0]?.message ?? result.error ?? t.unavailable);
    } catch { setError(t.unavailable); }
    busy.current = false; setLoading(false);
  }
  async function submit() {
    if (busy.current || !preview || confirmation !== "ELIMINA" || (preview.activeCopies ?? 0) > 0) return;
    busy.current = true; setPending(true); setError("");
    try {
      const response = await fetch(`/api/admin/editions/${id}/deletion`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fingerprint: preview.fingerprint, confirmation }),
      });
      const result = await response.json();
      if (response.ok && result.success === true) {
        dialog.current?.close(); router.push("/admin?eliminato=1"); router.refresh(); return;
      }
      setError(result.errors?.[0]?.message ?? result.error ?? t.unavailable);
    } catch { setError(t.unavailable); }
    // Reopen a fresh preview after ANY uncertain or conflicting outcome.
    setPreview(null); setConfirmation(""); busy.current = false; setPending(false);
  }
  const name = preview ? groupDisplayName({ title: preview.quizTitle, slug: preview.slug, description: null, level: null, primaryCategory: preview.category, topic: null, categories: [], editions: [] }, {
    number: preview.number, title: preview.title ?? `Gruppo ${preview.number}`, displayName: preview.displayName, questionCount: preview.currentQuestions, categories: [],
  }) : "";
  return <section aria-label={t.action} className="space-y-4 rounded-xl border-2 border-red-700 p-4">
    <h2 className="text-xl font-bold text-red-800">{t.action}</h2>
    <p>{t.help}</p>
    <button ref={trigger} type="button" className={destructive} onClick={() => void open()}>{t.action}</button>
    <dialog ref={dialog} aria-labelledby="delete-group-title" aria-describedby="delete-group-warning"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-red-700 bg-white p-5 text-stone-900 backdrop:bg-black/60 [overflow-wrap:anywhere]"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled)")];
        const first = controls[0], last = controls.at(-1);
        if (!first || !last) { event.preventDefault(); title.current?.focus(); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === title.current)) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first.focus();
        }
      }}
      onCancel={(event) => { if (pending || loading) event.preventDefault(); }}
      onClose={() => trigger.current?.focus()}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2 ref={title} tabIndex={-1} id="delete-group-title" className="text-2xl font-bold text-red-800">{t.action}</h2>
        <p id="delete-group-warning">{t.warning}</p>
        {loading && <p role="status"><Spinner />{t.loading}</p>}
        {preview && <>
          <dl className="space-y-2">
            <div><dt className="font-bold">Gruppo</dt><dd>{name}</dd></div>
            <div><dt className="font-bold">Categoria</dt><dd>{primaryCategoryLabel(preview.category)}</dd></div>
            <div><dt className="font-bold">Identità del gruppo</dt><dd>{preview.slug} · Gruppo {preview.number}<br /><span className="text-sm">{preview.id}</span></dd></div>
            <div><dt className="font-bold">Attualmente pubblicato</dt><dd>{preview.published ? "Sì" : "No"}</dd></div>
            <div><dt className="font-bold">Revisioni (bozze e pubblicate)</dt><dd>{preview.revisionCount}</dd></div>
            <div><dt className="font-bold">Domande nella revisione attiva o nell’ultima bozza</dt><dd>{preview.currentQuestions}</dd></div>
            <div><dt className="font-bold">Record di domande in tutte le revisioni</dt><dd>{preview.questionRecords}</dd></div>
            <div><dt className="font-bold">Tentativi e risultati salvati</dt><dd>{preview.attemptCount}</dd></div>
            <div><dt className="font-bold">Risposte salvate</dt><dd>{preview.answerCount}</dd></div>
            {(preview.physicalVersions ?? 0) > 0 && <>
              <div><dt className="font-bold">{t.physicalVersions}</dt><dd>{preview.physicalVersions}</dd></div>
              <div><dt className="font-bold">{t.physicalKeys}</dt><dd>{preview.physicalKeys}</dd></div>
            </>}
          </dl>
          {(preview.activeCopies ?? 0) > 0 && <p role="status">{t.activeCopy}</p>}
          {preview.copyCount > 0 && <p>{t.copies} Copie: {preview.copyCount}.</p>}
          <p>{t.help}</p>
          <label className="block space-y-2"><span>{t.confirm}</span><input autoComplete="off" spellCheck={false} value={confirmation} disabled={pending} onChange={(event) => setConfirmation(event.target.value)} className="min-h-12 w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base" /></label>
        </>}
        {error && <p ref={alert} role="alert" tabIndex={-1}>{error}</p>}
        {pending && <p role="status"><Spinner />{t.pending}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" className="action-secondary" disabled={pending || loading} onClick={() => dialog.current?.close()}>{t.cancel}</button>
          <button type="submit" className={destructive} disabled={pending || loading || !preview || confirmation !== "ELIMINA" || (preview.activeCopies ?? 0) > 0}>{t.action}</button>
        </div>
      </form>
    </dialog>
  </section>;
}
