"use client";

import { useEffect, useRef, useState } from "react";
import type { DiscardPreview } from "@/lib/admin/discard-draft";
import { Spinner } from "./loading-indicator";
import { useAdminUnsaved } from "./use-admin-unsaved";

export type DiscardTarget = { groupId: string; draftId: string; title: string; number: number; trigger: HTMLButtonElement };
export type DiscardResult = "success" | "changed" | "unknown" | "unavailable";

export function AdminDiscardDialog({ target, onClose }: {
  target: DiscardTarget;
  onClose: (result?: DiscardResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<DiscardPreview>();
  const url = `/api/admin/editions/${target.groupId}/discard`;
  useAdminUnsaved(busy, { busy, requestDiscard: () => {} });

  useEffect(() => {
    const controller = new AbortController();
    const modal = dialog.current!;
    modal.showModal();
    cancel.current?.focus();
    async function load() {
      try {
        const response = await fetch(`${url}?draft=${target.draftId}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]), cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const data: DiscardPreview = await response.json();
        if (data.groupId !== target.groupId || data.draftId !== target.draftId) throw new Error();
        if (!controller.signal.aborted) setPreview(data);
      } catch {
        if (!controller.signal.aborted) onClose("unavailable");
      }
    }
    void load();
    return () => { controller.abort(); modal.close(); };
  }, [target, url, onClose]);

  async function confirm() {
    if (!preview || locked.current) return;
    locked.current = true;
    setBusy(true);
    const { draftId, activeId, version } = preview;
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId, activeId, version }), signal: AbortSignal.timeout(90_000),
      });
      if (response.status === 409) return onClose("changed");
      if (response.ok && (await response.json()).discarded === draftId) return onClose("success");
      onClose(response.status < 500 ? "unavailable" : "unknown");
    } catch { onClose("unknown"); }
  }

  return <dialog ref={dialog} aria-labelledby="discard-heading" aria-describedby="discard-details discard-description"
    onCancel={event => { event.preventDefault(); if (!locked.current) onClose(); }}
    className="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-900/50 sm:p-6">
    <h2 id="discard-heading" className="text-xl font-semibold">Scartare la bozza?</h2>
    <div id="discard-details" aria-live="polite" className="mt-4 rounded-xl bg-slate-50 p-3 wrap-anywhere">
      {preview ? <>
        <p className="text-sm text-slate-600">{target.title} · Gruppo {target.number}</p>
        <p className="font-semibold">{preview.name}</p>
        <p>Bozza n. {preview.number} · {preview.count.toLocaleString("it-IT")} {preview.count === 1 ? "domanda" : "domande"}</p>
        {preview.changes && <p className="mt-2 border-t border-slate-200 pt-2 text-sm text-slate-700">
          Rispetto alla versione pubblicata<br />
          Aggiunte: {preview.changes.added} · Modificate: {preview.changes.modified} · Rimosse: {preview.changes.removed}
        </p>}
      </> : <span className="inline-flex items-center gap-2"><Spinner />Verifica della bozza…</span>}
    </div>
    <p id="discard-description" className="mt-4 text-slate-700">La bozza verrà eliminata definitivamente. La revisione pubblicata e i risultati degli studenti resteranno invariati.</p>
    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
      <button ref={cancel} type="button" className="action-secondary px-3 py-2" disabled={busy}
        onClick={() => { if (!locked.current) onClose(); }}>Annulla</button>
      <button type="button" disabled={!preview || busy} onClick={confirm} aria-live="polite"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-red-700 px-3 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-70">
        {busy ? <><Spinner />Eliminazione in corso…</> : "Scarta bozza"}
      </button>
    </div>
  </dialog>;
}
