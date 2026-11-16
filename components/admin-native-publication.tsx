"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ScalableContext } from "@/lib/admin/scalable-import-model";

type Status = { status: string; phase: string; step: number; checkedCount: number; errorCount: number; errors: { field_path: string; message: string }[]; cursor: string | null; publishedAt: string | null };
export function AdminNativePublication({ context, disabled = false }: { context: ScalableContext; disabled?: boolean }) {
  const router = useRouter();
  const lock = useRef(false), operation = useRef<string | null>(null), settingsIntent = useRef<{ value: string; id: string } | null>(null);
  const [pending, setPending] = useState(false), [error, setError] = useState("");
  const [status, setStatus] = useState<Status>(), [confirmed, setConfirmed] = useState(false);
  const [title, setTitle] = useState(context.title), [shuffle, setShuffle] = useState(context.settings.shuffleQuestions);
  const [policy, setPolicy] = useState(context.settings.questionSelection ?? "omitted");
  const errorRef = useRef<HTMLParagraphElement>(null);
  const unavailable = pending || disabled;
  async function request(operation: string, input: unknown, url = "/api/admin/scalable") {
    let response: Response;
    try { response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-operation": operation }, body: JSON.stringify(input) }); }
    catch { throw new Error("Operazione non disponibile. Riprova più tardi."); }
    let value;
    try { value = await response.json(); } catch { throw new Error("Operazione non disponibile. Riprova più tardi."); }
    if (!response.ok || value.success === false) throw new Error(response.status === 429 ? "Troppe richieste. Attendi prima di riprovare." : value.errors?.[0]?.message ?? "Operazione non disponibile.");
    return value;
  }
  async function perform(work: () => Promise<void>) {
    if (lock.current || disabled) return;
    lock.current = true; setPending(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Operazione non disponibile."); setTimeout(() => errorRef.current?.focus(), 0); }
    finally { lock.current = false; setPending(false); }
  }
  const target = { revisionId: context.revisionId, generation: context.generation, activeRevisionId: context.activeRevisionId };
  if (!context.transportEnabled) return null;
  if (context.status === "published") return <section className="space-y-3" aria-busy={pending}>
    {error && <p role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
    <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => {
      operation.current ??= crypto.randomUUID();
      const result = await request(context.activeRevisionId === context.revisionId ? "begin" : "recover", { groupId: context.groupId, sourceId: context.revisionId, activeRevisionId: context.activeRevisionId, operationId: operation.current });
      router.push(`/admin/bozze/${result.revisionId}`); router.refresh();
    })}>{context.activeRevisionId === context.revisionId ? "Prepara bozza di correzione" : "Recupera questa revisione in una nuova bozza"}</button>
  </section>;
  if (context.copyState !== "complete") return null;
  return <section className="space-y-3 rounded-xl border border-stone-400 p-4" aria-busy={pending} aria-label="Validazione e pubblicazione">
    <h2 className="text-xl font-bold">Validazione e pubblicazione</h2>
    {error && <p role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
    <p>Verifica tutta la bozza prima di pubblicarla. Ogni modifica richiede una nuova validazione.</p>
    <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => { setConfirmed(false); setStatus(await request("certify", target)); })}>Verifica la pagina successiva</button>
    <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => { setStatus(await request("certification-status", { revisionId: target.revisionId, generation: target.generation })); })}>Controlla la validazione</button>
    {status && <>
      <p role="status">{status.status === "complete" ? "Validazione completata" : status.status === "failed" ? "Validazione non riuscita" : "Validazione in corso"} · Passo {status.step} · Domande verificate: {status.checkedCount} · Errori: {status.errorCount}</p>
      <ul>{status.errors.map((item, i) => <li key={i}>{item.field_path}: {item.message}</li>)}</ul>
      {status.cursor && <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => setStatus(await request("certification-status", { revisionId: target.revisionId, generation: target.generation, cursor: status.cursor })))}>Altri errori</button>}
      {status.status === "complete" && <>
        <label className="flex min-h-11 items-center gap-3"><input className="h-11 w-11 shrink-0" type="checkbox" checked={confirmed} disabled={unavailable} onChange={e => setConfirmed(e.target.checked)} />Confermo la pubblicazione della revisione verificata</label>
        <button className="action-primary" disabled={!confirmed || unavailable} onClick={() => void perform(async () => { await request("publish", { generation: target.generation, activeRevisionId: target.activeRevisionId }, `/api/admin/drafts/${target.revisionId}/publish`); router.refresh(); })}>Pubblica</button>
      </>}
    </>}
    <details><summary className="min-h-11">Impostazioni della bozza</summary><div className="space-y-3">
      <label className="block">Titolo della bozza<input className="min-h-12 w-full min-w-0 rounded border p-3 text-base" maxLength={200} disabled={unavailable} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="flex min-h-11 items-center gap-3"><input className="h-11 w-11 shrink-0" type="checkbox" disabled={unavailable} checked={shuffle} onChange={e => setShuffle(e.target.checked)} />Mescola le domande</label>
      <label className="block">Selezione delle domande<select className="min-h-12 w-full rounded border p-3 text-base" disabled={unavailable} value={policy} onChange={e => setPolicy(e.target.value)}><option value="omitted">Impostazione originale</option><option value="one-per-slot">Una domanda per posizione</option><option value="all-questions">Tutte le domande</option></select></label>
      <button className="action-secondary" disabled={unavailable || !title.trim()} onClick={() => void perform(async () => {
        const settings = { shuffleOptions: context.settings.shuffleOptions, correctionMode: context.settings.correctionMode };
        const input = { ...target, groupId: context.groupId, title, settings: { ...settings, shuffleQuestions: shuffle, ...(policy !== "omitted" ? { questionSelection: policy } : {}) } };
        // Keep exact intent across an uncertain reply; a changed intent gets a new UUID.
        const value = JSON.stringify(input); if (settingsIntent.current?.value !== value) settingsIntent.current = { value, id: crypto.randomUUID() };
        await request("settings", { ...input, operationId: settingsIntent.current.id }); setStatus(undefined); setConfirmed(false); router.refresh();
      })}>Salva impostazioni della bozza</button>
    </div></details>
  </section>;
}
