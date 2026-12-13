"use client";

import { Spinner } from "@/components/loading-indicator";
import Link from "@/components/page-link";
import { useEffect, useRef, useState } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { adminRequest, AdminRequestError, runAdminPages } from "@/lib/admin/scalable-admin-client";
import type { CertificationStatus, ScalableContext } from "@/lib/admin/scalable-import-model";
import { validationMessage } from "@/lib/strings/admin-validation-it";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";

const phaseLabels: Record<string, string> = { header: "Impostazioni", declarations: "Filtri", questions: "Domande", coverage: "Copertura" };


export function AdminNativePublication({ context, disabled = false, onDirty, onBusy, refresh }: {
  context: ScalableContext; disabled?: boolean; onDirty?: (value: boolean) => void; onBusy?: (value: boolean) => void;
  refresh?: () => Promise<ScalableContext>;
}) {
  const router = useFeedbackRouter();
  const lock = useRef(false), stop = useRef(false);
  const operation = useRef<string | null>(null);
  const settingsIntent = useRef<{ value: string; id: string } | null>(null);
  const [pending, setPending] = useState(false), [running, setRunning] = useState(false), [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<CertificationStatus>();
  const [confirmed, setConfirmed] = useState(false), [published, setPublished] = useState(false);
  const [title, setTitle] = useState(context.title), [shuffle, setShuffle] = useState(context.settings.shuffleQuestions);
  const [policy, setPolicy] = useState(context.settings.questionSelection ?? "omitted");
  const errorRef = useRef<HTMLParagraphElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const unavailable = pending || disabled;
  const settingsDirty = title !== context.title || shuffle !== context.settings.shuffleQuestions || policy !== (context.settings.questionSelection ?? "omitted");
  const { revisionId, generation, activeRevisionId } = context;
  const target = { revisionId, generation, activeRevisionId };
  const certification = context.overview?.certification;
  const certificationStatus = "certification-status";
  useEffect(() => { onDirty?.(settingsDirty); return () => onDirty?.(false); }, [settingsDirty, onDirty]);
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);
  useEffect(() => {
    if (!context.transportEnabled || context.status !== "draft" || certification !== "own") return;
    let current = true;
    adminRequest<CertificationStatus>(certificationStatus, { revisionId, generation }).then(result => {
      if (current && !lock.current) setStatus(result);
    }).catch(() => {
      if (current && !lock.current) setError("Impossibile leggere l’esito della validazione. Riprova dalla bozza.");
    });
    return () => { current = false; };
  }, [certification, context.status, context.transportEnabled, revisionId, generation]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => { if (published || status?.status === "complete" || status?.status === "failed") resultRef.current?.focus(); }, [published, status?.status]);

  async function perform(work: () => Promise<void>) {
    if (lock.current || disabled) return;
    lock.current = true; setPending(true); onBusy?.(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : t.failed); }
    finally { lock.current = false; setPending(false); onBusy?.(false); }
  }
  async function validate() {
    stop.current = false; setRunning(true); setPaused(false); setConfirmed(false);
    try {
      const complete = await runAdminPages(status?.step ?? -1,
        () => adminRequest<CertificationStatus>("certify", target), setStatus,
        next => next.status !== "running", () => stop.current);
      setPaused(!complete);
      await refresh?.().catch(() => undefined);
    } catch (error) {
      // A lost response can have committed a checkpoint. Do not retry the write automatically.
      if (error instanceof AdminRequestError && (error.status === 0 || error.status >= 500)) {
        const latest = await refresh?.().catch(() => undefined);
        if (latest?.generation === generation && latest.overview?.certification === "own") {
          const recovered = await adminRequest<CertificationStatus>(certificationStatus, { revisionId, generation }).catch(() => undefined);
          if (recovered) { setStatus(recovered); if (recovered.status !== "running") return; }
        }
      }
      setPaused(true);
      throw error;
    } finally { setRunning(false); }
  }
  async function publish() {
    try { await adminRequest("publish", { generation, activeRevisionId }, `/api/admin/drafts/${revisionId}/publish`); }
    catch (error) {
      if (!(error instanceof AdminRequestError) || ![0, 409, 503].includes(error.status)) throw error;
      const latest = await refresh?.().catch(() => undefined);
      if (latest?.activeRevisionId !== revisionId || latest?.status !== "published") throw error;
    }
    setPublished(true); setConfirmed(false);
    if (refresh) await refresh().catch(() => setError("Pubblicazione confermata. Riapri il gruppo per aggiornare i dati."));
    else router.refresh();
  }
  if (!context.transportEnabled) return null;
  if (context.status === "published") return <section className="space-y-3" aria-busy={pending}>
    {error && <p role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
    {context.activeRevisionId === revisionId ? <Link className="action-primary" href={`/admin/importa?gruppo=${context.groupId}`}>Prepara bozza di correzione</Link>
      : <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => {
        operation.current ??= crypto.randomUUID();
        const result = await adminRequest<{ revisionId: string }>("recover", { groupId: context.groupId, sourceId: revisionId, activeRevisionId, operationId: operation.current });
        router.push(`/admin/bozze/${result.revisionId}`);
      })}>{pending && <Spinner />}Recupera questa revisione in una nuova bozza</button>}
  </section>;
  if (context.copyState !== "complete") return null;
  const ready = status?.status === "complete" && !settingsDirty;
  const blocked = status?.status === "failed";
  return <section className="space-y-3 rounded-xl border border-stone-400 p-4" aria-busy={pending} aria-label="Validazione e pubblicazione">
    <h2 className="text-xl font-bold">{pending && <Spinner />}Validazione e pubblicazione</h2>
    {error && <p role="alert" tabIndex={-1} ref={errorRef}>{error}</p>}
    {published ? <p role="status" tabIndex={-1} ref={resultRef}>Revisione pubblicata. I nuovi tentativi useranno questa revisione.</p> : <>
      {status ? <p role="status" tabIndex={-1} ref={resultRef}>
        {ready ? "Validazione completata" : blocked ? "Pubblicazione bloccata" : settingsDirty ? "Salva o annulla le modifiche prima di pubblicare" : running ? "Validazione in corso" : "Validazione da riprendere"}
        {status.status === "running" && phaseLabels[status.phase] ? ` · ${phaseLabels[status.phase]}` : ""}
        {` · Domande verificate: ${status.checkedCount}${context.questionCount === null ? "" : ` di ${context.questionCount}`} · Errori: ${status.errorCount}`}
      </p> : <p>{certification === "other" ? "La validazione è associata a un altro amministratore." : "Verifica la bozza prima di pubblicarla. Ogni modifica salvata richiede una nuova validazione."}</p>}
      {running ? <button className="action-secondary" onClick={() => { stop.current = true; setPaused(true); }} disabled={paused}>Interrompi dopo questa pagina</button>
        : !ready && !blocked && !settingsDirty && <button className="action-primary" disabled={unavailable || certification === "other"} onClick={() => void perform(validate)}>{paused || status?.status === "running" ? "Riprendi la validazione" : "Valida la bozza"}</button>}
      {paused && !running && <p role="status">Puoi riprendere la validazione dall’ultimo avanzamento salvato.</p>}
      {status && <>
        {!!status.errors.length && <ul className="list-disc space-y-1 pl-5">{status.errors.map(item => <li key={item.error_number}>{validationMessage(item)}</li>)}</ul>}
        {blocked && <p>La bozza è salvata. Aggiungi le domande mancanti o correggi i campi indicati, poi convalida di nuovo.</p>}
        {status.cursor && <button className="action-secondary" disabled={unavailable} onClick={() => void perform(async () => {
          setStatus(await adminRequest<CertificationStatus>(certificationStatus, { revisionId, generation, cursor: status.cursor }));
        })}>Altri errori</button>}
      </>}
      {ready && <>
        <p>La revisione verificata diventerà quella usata dai nuovi tentativi. I tentativi precedenti conservano la revisione e il voto originali.</p>
        <label className="flex min-h-11 items-center gap-3"><input className="h-5 w-5 shrink-0" type="checkbox" checked={confirmed} disabled={unavailable} onChange={event => setConfirmed(event.target.checked)} />Confermo la pubblicazione della revisione verificata</label>
        <button className="action-primary" disabled={!confirmed || unavailable} onClick={() => void perform(publish)}>Pubblica</button>
      </>}
    </>}
    <details><summary className="min-h-11">Impostazioni della bozza</summary><div className="space-y-3">
      <label className="block">Titolo della bozza<input className="min-h-12 w-full min-w-0 rounded border p-3 text-base" maxLength={200} disabled={unavailable || published} value={title} onChange={e => { setTitle(e.target.value); setConfirmed(false); }} /></label>
      <label className="flex min-h-11 items-center gap-3"><input className="h-5 w-5 shrink-0" type="checkbox" disabled={unavailable || published} checked={shuffle} onChange={e => { setShuffle(e.target.checked); setConfirmed(false); }} />Mescola le domande</label>
      <label className="block">Selezione delle domande<select className="min-h-12 w-full rounded border p-3 text-base" disabled={unavailable || published} value={policy} onChange={e => { setPolicy(e.target.value); setConfirmed(false); }}><option value="omitted">Impostazione originale</option><option value="one-per-slot">Una domanda per posizione</option><option value="all-questions">Tutte le domande</option></select></label>
      <button className="action-secondary" disabled={unavailable || published || !settingsDirty || !title.trim()} onClick={() => void perform(async () => {
        const settings = { shuffleOptions: context.settings.shuffleOptions, correctionMode: context.settings.correctionMode };
        const input = { ...target, groupId: context.groupId, title, settings: { ...settings, shuffleQuestions: shuffle, ...(policy !== "omitted" ? { questionSelection: policy } : {}) } };
        const value = JSON.stringify(input);
        if (settingsIntent.current?.value !== value) settingsIntent.current = { value, id: crypto.randomUUID() };
        await adminRequest("settings", { ...input, operationId: settingsIntent.current.id });
        setStatus(undefined); setConfirmed(false);
        if (refresh) await refresh(); else router.refresh();
      })}>Salva impostazioni della bozza</button>
      {settingsDirty && <button className="action-secondary" disabled={unavailable} onClick={() => {
        setTitle(context.title); setShuffle(context.settings.shuffleQuestions); setPolicy(context.settings.questionSelection ?? "omitted");
      }}>Annulla modifiche alle impostazioni</button>}
    </div></details>
  </section>;
}
