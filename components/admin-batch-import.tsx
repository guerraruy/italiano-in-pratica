"use client";

import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { AdminRequestError, retryDuration } from "@/lib/admin/scalable-admin-client";
import { checkSavedCoverage, persistJsonImport, type JsonImportJob, type JsonImportReceipt } from "@/lib/admin/run-json-import";
import type { CertificationStatus, ImportDestination } from "@/lib/admin/scalable-import-model";
import { validationMessage } from "@/lib/strings/admin-validation-it";
import { addedQuestionsIt, questionCountIt } from "@/lib/strings/scalable-imports-it";
import type { ValidationIssue } from "@/lib/validation/import-schema";
import { JsonFileInput } from "./json-file-input";
import { useAdminUnsaved } from "./use-admin-unsaved";

const uploadLimit = 2097152;
const tooLarge = "Il file supera il limite di 2 MiB. Dividi il JSON in lotti più piccoli.";
const maxAutomaticRetries = 3;

type Interruption = { failure: AdminRequestError; outcome: "saved" | "unknown" | "unsaved" };

function waitUntil(deadline: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function abort() { clearTimeout(timer); reject(signal.reason); }
    // Browser timers have a signed 32-bit delay. Longer waits are resumable manually.
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, Math.max(0, deadline - Date.now()));
    signal.addEventListener("abort", abort, { once: true });
  });
}

export function AdminBatchImport({ groupId, disabled, onBusy, onPending, onUnsaved, onRefreshPending, onSaved }: {
  groupId: string; disabled: boolean; onBusy: (busy: boolean) => void;
  onPending: (value: boolean) => void; onUnsaved: (value: boolean) => void;
  onRefreshPending: (value: boolean) => void;
  onSaved: (destination: ImportDestination) => void;
}) {
  const job = useRef<JsonImportJob | null>(null);
  const run = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [errors, setErrors] = useState<ValidationIssue[]>([]);
  const [receipt, setReceipt] = useState<JsonImportReceipt>();
  const [coverage, setCoverage] = useState<CertificationStatus>();
  const [coveragePending, setCoveragePending] = useState(false);
  const [legacyReady, setLegacyReady] = useState<boolean>();
  const [legacyIssues, setLegacyIssues] = useState<ValidationIssue[]>([]);
  const [interruption, setInterruption] = useState<Interruption>();
  const [remaining, setRemaining] = useState(0);

  const retryAt = interruption?.failure.retryAt;
  const waiting = !!retryAt && remaining > 0;
  const locked = busy || !!interruption;
  useAdminUnsaved(!!input || locked, { busy: locked, onDiscard: () => onUnsaved(false) });

  useEffect(() => () => {
    const active = run.current;
    run.current = null;
    active?.abort();
  }, []);
  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  useEffect(() => { if (receipt) resultRef.current?.focus(); }, [receipt]);

  function setRaw(value: string) {
    setInput(value);
    onUnsaved(!!value);
  }
  function recordSave(next: JsonImportJob) {
    const saved = next.receipt;
    if (saved || next.saveUncertain) onRefreshPending(!next.saved);
    if (!saved) return;
    const total = next.saved?.draft?.count ?? saved.total;
    setReceipt(previous => previous?.revisionId === saved.revisionId && previous.total === total ? previous : { ...saved, total });
    setCoveragePending(!!next.saved?.native || !next.saved);
    setRaw("");
  }
  async function complete(next: JsonImportJob, signal: AbortSignal) {
    for (let retries = 0; ; retries++) {
      try {
        const previousDestination = next.saved;
        const { destination } = await persistJsonImport(next, signal);
        signal.throwIfAborted();
        recordSave(next);
        if (!previousDestination) onSaved(destination);
        setInterruption(undefined);
        if (destination.native) {
          const result = await checkSavedCoverage(next, signal);
          signal.throwIfAborted();
          setCoverage(result);
        } else {
          setLegacyIssues(next.proof?.warnings ?? []);
          setLegacyReady(next.proof?.publishable ?? !next.proof?.warnings.length);
        }
        setCoveragePending(false);
        onPending(false);
        return;
      } catch (error) {
        if (signal.aborted) return;
        const failure = error instanceof AdminRequestError ? error : new AdminRequestError("Impossibile completare l’importazione. Riprova.", 0);
        const outcome = next.receipt ? "saved" : next.saveUncertain ? "unknown" : "unsaved";
        recordSave(next);
        if (failure.status === 429 || failure.status === 0 || failure.status >= 500 || outcome !== "unsaved" || next.copy && !next.draft) {
          setInterruption({ failure, outcome });
          onPending(true);
        } else {
          setInterruption(undefined);
          onPending(false);
          setErrors(failure.issues);
        }
        const wait = failure.retryAt ? failure.retryAt - Date.now() : 0;
        setRemaining(Math.max(0, Math.ceil(wait / 1000)));
        if (failure.status !== 429 || !failure.retryAt || retries >= maxAutomaticRetries || wait > 2_147_483_647) return;
        try { await waitUntil(failure.retryAt, signal); }
        catch { return; }
        setRemaining(0);
      }
    }
  }

  async function perform(work: (signal: AbortSignal) => Promise<void>) {
    if (run.current || disabled) return;
    const active = new AbortController();
    run.current = active;
    setBusy(true); onBusy(true); setErrors([]);
    try { await work(active.signal); }
    finally {
      if (run.current === active) {
        run.current = null;
        setBusy(false); onBusy(false);
      }
    }
  }

  function start(read: () => Promise<string>, origin: JsonImportJob["origin"]) {
    if (interruption) return;
    void perform(async signal => {
      setReceipt(undefined); setCoverage(undefined); setCoveragePending(false); setLegacyReady(undefined); setLegacyIssues([]);
      job.current = null;
      let raw;
      try { raw = await read(); }
      catch (error) {
        if (!signal.aborted) setErrors([{ path: "$", message: error instanceof AdminRequestError ? error.message : "Impossibile leggere il file JSON. Verifica che sia in formato UTF-8." }]);
        return;
      }
      if (signal.aborted) return;
      if (new TextEncoder().encode(raw).byteLength > uploadLimit) {
        setErrors([{ path: "$", message: tooLarge }]);
        return;
      }
      setRaw(raw);
      const next = { raw, origin, groupId, operationId: crypto.randomUUID() };
      job.current = next;
      await complete(next, signal);
    });
  }

  function abandon() {
    if (interruption?.outcome === "unknown" &&
      !window.confirm("Il salvataggio non è ancora confermato. Controlla la bozza prima di usare di nuovo questo file. Vuoi chiudere la verifica?")) return;
    run.current?.abort();
    job.current = null;
    setInterruption(undefined);
    setRaw("");
    onPending(false);
  }

  const total = receipt?.total === undefined ? "" : ` Totale nella bozza: ${receipt.total}.`;
  return <section className="space-y-4">
    <label htmlFor="import-file" className="block font-semibold">File JSON</label>
    <JsonFileInput id="import-file" disabled={disabled || locked} onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (!file || run.current) return;
      event.currentTarget.value = "";
      start(async () => {
        if (file.size > uploadLimit) throw new AdminRequestError(tooLarge, 413);
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      }, "file");
    }} />
    {busy && !waiting && <p role="status"><Spinner />{coveragePending ? "Verifica della copertura in corso…" : "Importazione in corso…"}</p>}
    {receipt && <div className="space-y-2">
      <p role="status" tabIndex={-1} ref={resultRef}>{coveragePending
        ? `${questionCountIt(receipt.inserted)} ${receipt.inserted === 1 ? "salvata" : "salvate"}.${total}${!busy || waiting ? " Verifica della copertura in attesa." : ""}`
        : `Importazione completata: ${addedQuestionsIt(receipt.inserted)}.${total}`}</p>
      {(coverage?.status === "failed" || legacyReady === false && !coverage) && <>
        <p role="status">Pubblicazione bloccata. Correggi i problemi di copertura prima di pubblicare.</p>
        {coverage?.errors.length ? <ul className="list-disc pl-5">{coverage.errors.map(item => <li key={item.error_number}>{validationMessage(item)}</li>)}</ul>
          : <ul className="list-disc pl-5">{legacyIssues.map(issue => <li key={issue.path + issue.message}>{issue.message}</li>)}</ul>}
      </>}
      {(coverage?.status === "complete" || legacyReady === true) && <p role="status">Copertura verificata. La bozza è pronta per la pubblicazione.</p>}
    </div>}
    {interruption && <div className="space-y-2">
      {interruption.outcome === "unknown" && <p role="status">Verifica del salvataggio in corso. Non selezionare nuovamente il file.</p>}
      {interruption.outcome === "unsaved" && <p role="status">Importazione sospesa. Le domande non sono state ancora salvate.</p>}
      {interruption.failure.status !== 429 && <p role="status">{interruption.outcome === "unknown" && (interruption.failure.status === 0 || interruption.failure.status >= 500)
        ? "La verifica è interrotta. Riprendila da qui."
        : interruption.failure.message}</p>}
      {waiting && <>
        <p role="status">{busy ? "L’operazione riprenderà automaticamente." : "Potrai riprendere l’operazione al termine dell’attesa."}</p>
        <p aria-live="off">Tempo rimanente: {retryDuration(remaining)}</p>
      </>}
      <div className="flex flex-wrap gap-3">
        {!busy && <button className="action-secondary" disabled={waiting || disabled} onClick={() => {
          const pending = job.current;
          if (pending) void perform(signal => complete(pending, signal));
        }}>{interruption.outcome === "saved" ? "Riprendi la verifica" : interruption.outcome === "unknown" ? "Verifica il salvataggio" : "Riprendi l’importazione"}</button>}
        {busy && waiting && interruption.outcome === "unknown" && <button className="action-secondary" onClick={() => run.current?.abort()}>Interrompi la ripresa automatica</button>}
        {(!busy || waiting && interruption.outcome !== "unknown") && <button className="action-secondary" onClick={abandon}>
          {interruption.outcome === "saved" ? "Interrompi la verifica" : interruption.outcome === "unknown" ? "Chiudi la verifica" : "Annulla importazione"}
        </button>}
      </div>
    </div>}
    {!!errors.length && <div role="alert" tabIndex={-1} ref={alert} className="space-y-2 text-red-800">
      {errors.map((issue, index) => <p key={index}>{issue.path === "$" ? issue.message : `${issue.path}: ${issue.message}`}</p>)}
    </div>}
    <details className="space-y-3">
      <summary className="min-h-11">Incolla JSON</summary>
      <label htmlFor="import-json" className="block">Contenuto JSON</label>
      <textarea id="import-json" rows={6} className="w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base" spellCheck={false}
        value={input} readOnly={locked} onChange={event => { setRaw(event.target.value); setErrors([]); }} />
      <button className="action-secondary" disabled={disabled || locked || !input}
        onClick={() => start(async () => input, "paste")}>Importa il JSON incollato</button>
    </details>
  </section>;
}
