"use client";

import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { AdminRequestError } from "@/lib/admin/scalable-admin-client";
import { checkSavedCoverage, persistJsonImport, type JsonImportJob } from "@/lib/admin/run-json-import";
import type { CertificationStatus, ImportDestination } from "@/lib/admin/scalable-import-model";
import { validationMessage } from "@/lib/strings/admin-validation-it";
import { addedQuestionsIt } from "@/lib/strings/scalable-imports-it";
import type { ValidationIssue } from "@/lib/validation/import-schema";
import { JsonFileInput } from "./json-file-input";
import { useAdminUnsaved } from "./use-admin-unsaved";

export function AdminBatchImport({ groupId, destination, disabled, onBusy, onUncertain, onUnsaved, onSaved }: {
  groupId: string; destination?: ImportDestination; disabled: boolean; onBusy: (busy: boolean) => void;
  onUncertain: (value: boolean) => void; onUnsaved?: (value: boolean) => void;
  onSaved: (destination: ImportDestination) => void;
}) {
  const job = useRef<JsonImportJob | null>(null);
  const locked = useRef(false);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [inputGroup, setInputGroup] = useState(groupId);
  const [errors, setErrors] = useState<ValidationIssue[]>([]);
  const [receipt, setReceipt] = useState<{ groupId: string; revisionId: string; generation: number | null; inserted: number; total: number }>();
  const [coverage, setCoverage] = useState<CertificationStatus>();
  const [legacyReady, setLegacyReady] = useState<boolean>();
  const [legacyIssues, setLegacyIssues] = useState<ValidationIssue[]>([]);
  const [coverageError, setCoverageError] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const generation = destination?.native?.generation ?? null;
  const currentReceipt = receipt && receipt.groupId === groupId && receipt.revisionId === destination?.draft?.id && receipt.generation === generation ? receipt : undefined;
  const currentCoverage = currentReceipt && coverage?.revisionId === currentReceipt.revisionId && coverage.generation === currentReceipt.generation ? coverage : undefined;
  const currentInput = inputGroup === groupId ? input : "";
  const currentErrors = inputGroup === groupId ? errors : [];
  const unsaved = !!currentInput && !currentReceipt;
  useAdminUnsaved(unsaved || busy, { busy, onDiscard: () => onUnsaved?.(false) });
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  useEffect(() => { if (receipt) resultRef.current?.focus(); }, [receipt]);

  function setRaw(value: string) {
    setInput(value);
    onUnsaved?.(!!value);
  }
  function updateUncertainty(value: boolean) {
    setUncertain(value);
    onUncertain(value);
  }
  async function complete(next: JsonImportJob) {
    try {
      const { destination, inserted } = await persistJsonImport(next);
      setReceipt({ groupId: destination.id, revisionId: destination.draft!.id, generation: destination.native?.generation ?? null, inserted, total: destination.draft!.count! });
      onSaved(destination); setRaw(""); updateUncertainty(false);
      if (!destination.native) {
        setLegacyIssues(next.proof?.warnings ?? []);
        setLegacyReady(next.proof?.publishable ?? !next.proof?.warnings.length);
      }
    } catch (error) {
      const failure = error instanceof AdminRequestError ? error : new AdminRequestError("Impossibile completare l’importazione. Riprova.", 0);
      updateUncertainty(!!next.saveUncertain || !!next.receipt);
      setErrors(failure.issues);
      setCanRetry(failure.status === 0 || failure.status === 429 || failure.status >= 500 || !!next.saveUncertain || !!next.receipt || !!next.copy && !next.draft);
      return;
    }
    if (!next.saved?.native) return;
    setVerificationPending(true);
    try { setCoverage(await checkSavedCoverage(next)); }
    catch (error) { setCoverageError(error instanceof Error ? error.message : "Impossibile verificare la copertura."); }
    finally { setVerificationPending(false); }
  }

  async function perform(work: () => Promise<void>) {
    if (locked.current || disabled) return;
    locked.current = true; setBusy(true); onBusy(true); setErrors([]); setCoverageError(""); setCanRetry(false);
    try { await work(); }
    finally { locked.current = false; setBusy(false); onBusy(false); }
  }

  function start(read: () => Promise<string>, origin: JsonImportJob["origin"]) {
    if (uncertain) return;
    void perform(async () => {
      setReceipt(undefined); setCoverage(undefined); setLegacyReady(undefined); setLegacyIssues([]); setInputGroup(groupId);
      job.current = null;
      let raw;
      try { raw = await read(); }
      catch (error) {
        setErrors([{ path: "$", message: error instanceof AdminRequestError ? error.message : "Impossibile leggere il file JSON. Verifica che sia in formato UTF-8." }]);
        return;
      }
      if (new TextEncoder().encode(raw).byteLength > 2097152) {
        setErrors([{ path: "$", message: "Il file supera il limite di 2 MiB. Dividi il JSON in lotti più piccoli." }]);
        return;
      }
      setRaw(raw);
      const next = { raw, origin, groupId, operationId: crypto.randomUUID() };
      job.current = next;
      await complete(next);
    });
  }

  return <section className="space-y-4" aria-busy={busy}>
    <label htmlFor="import-file" className="block font-semibold">File JSON</label>
    <JsonFileInput id="import-file" disabled={disabled || busy || uncertain} onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (!file || locked.current) return;
      event.currentTarget.value = "";
      start(async () => {
        if (file.size > 2097152) throw new AdminRequestError("Il file supera il limite di 2 MiB. Dividi il JSON in lotti più piccoli.", 413);
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      }, "file");
    }} />
    {busy && <p role="status"><Spinner />{verificationPending ? "Verifica della copertura in corso…" : "Importazione in corso…"}</p>}
    {currentReceipt && <div className="space-y-2">
      <p role="status" tabIndex={-1} ref={resultRef}>Importazione completata: {addedQuestionsIt(currentReceipt.inserted)}. Totale nella bozza: {currentReceipt.total}.</p>
      {(currentCoverage?.status === "failed" || legacyReady === false && !currentCoverage) && <>
        <p role="status">Pubblicazione bloccata. Correggi i problemi di copertura prima di pubblicare.</p>
        {currentCoverage?.errors.length ? <ul className="list-disc pl-5">{currentCoverage.errors.map(item => <li key={item.error_number}>{validationMessage(item)}</li>)}</ul>
          : <ul className="list-disc pl-5">{legacyIssues.map(issue => <li key={issue.path + issue.message}>{issue.message}</li>)}</ul>}
      </>}
      {(currentCoverage?.status === "complete" || legacyReady === true) && <p role="status">Copertura verificata. La bozza è pronta per la pubblicazione.</p>}
      {coverageError && <>
        <p role="status">Verifica della copertura interrotta. {coverageError}</p>
        <button className="action-secondary" disabled={busy || disabled} onClick={() => {
          const pending = job.current;
          if (pending) void perform(() => complete(pending));
        }}>Riprendi la verifica</button>
      </>}
    </div>}
    {!!currentErrors.length && <div role="alert" tabIndex={-1} ref={alert} className="space-y-2 text-red-800">
      {currentErrors.map((issue, index) => <p key={index}>{issue.path === "$" ? issue.message : `${issue.path}: ${issue.message}`}</p>)}
    </div>}
    {!!currentErrors.length && (canRetry || uncertain) && <button className="action-secondary" disabled={busy || disabled} onClick={() => {
      const pending = job.current;
      if (pending) void perform(() => complete(pending));
    }}>Riprova la stessa importazione</button>}
    <details className="space-y-3">
      <summary className="min-h-11">Incolla JSON</summary>
      <label htmlFor="import-json" className="block">Contenuto JSON</label>
      <textarea id="import-json" rows={6} className="w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base" spellCheck={false}
        value={currentInput} readOnly={busy || uncertain} onChange={event => { setInputGroup(groupId); setRaw(event.target.value); setErrors([]); }} />
      <button className="action-secondary" disabled={disabled || busy || uncertain || !currentInput}
        onClick={() => start(async () => currentInput, "paste")}>Importa il JSON incollato</button>
    </details>
  </section>;
}
