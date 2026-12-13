"use client";
import { Spinner } from "@/components/loading-indicator";
import { AdminConjugationCoverage } from "@/components/admin-conjugation-coverage";
import type { ConjugationCoverageComparison } from "@/lib/quiz/conjugation-coverage";
import { useAdminUnsaved } from "./use-admin-unsaved";
import Link from "@/components/page-link";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { useEffect, useRef, useState } from "react";
import { addedQuestionsIt } from "@/lib/strings/scalable-imports-it";
import { incrementalIt as t } from "@/lib/strings/incremental-it";
import { categoryLabel } from "@/lib/catalog/catalog";
import { PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import { PromptReview } from "@/components/prompt-review";
import { promptProposals } from "@/lib/quiz/prompt-normalization";
import type { ImportedQuestion, ValidationIssue } from "@/lib/validation/import-schema";

type Preview = { coverage?: ConjugationCoverageComparison | null; filters?: Array<{ key: string; label: string; values: string[] }>; token: string; title: string; draftId: string | null; targetNumber: number;
  summary: { existing: number; incoming: number; total: number; verbs: string[]; tenses: string[] };
  warnings: ValidationIssue[]; similarities: ValidationIssue[]; publishable: boolean; additions: ImportedQuestion[] };
export function AdminIncremental({ id }: { id: string }) {
  const router = useFeedbackRouter();
  const [raw, setRaw] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const readVersion = useRef(0);
  const fileReading = useRef(false);
  const [readingFile, setReadingFile] = useState(false);
  const [fileName, setFileName] = useState<string>();
  const [source, setSource] = useState("paste");
  const [preview, setPreview] = useState<Preview>();
  const [errors, setErrors] = useState<ValidationIssue[]>([]);
  const [errorStage, setErrorStage] = useState(t.confirmationFailed as string);
  const [saved, setSaved] = useState<{ id: string; inserted: number; total: number }>();
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const alert = useRef<HTMLDivElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  const [continueBatch, setContinueBatch] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  useAdminUnsaved(!!raw && !saved);
  useEffect(() => { if (!saved && continueBatch) paste.current?.focus(); }, [saved, continueBatch]);
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  useEffect(() => { if (preview) summary.current?.focus(); }, [preview]);
  function reset() { setPreview(undefined); setErrors([]); setErrorStage(t.structureInvalid); setSaved(undefined); }
  async function loadFile(file?: File) {
    const version = ++readVersion.current;
    if (!file) return;
    reset();
    fileReading.current = false; setReadingFile(false);
    if (file.size > 2097152) { setErrors([{ path: "$", message: t.tooLarge }]); return; }
    fileReading.current = true; setReadingFile(true);
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      if (version === readVersion.current) { setRaw(text); setFileName(file.name); setSource("file"); }
    } catch {
      if (version === readVersion.current) setErrors([{ path: "$", message: t.invalid }]);
    } finally {
      if (version === readVersion.current) { fileReading.current = false; setReadingFile(false); }
    }
  }
  async function submit(operation: "preview" | "confirm") {
    if (lock.current || fileReading.current) return;
    lock.current = true; setPending(true); setErrors([]);
    try {
      const response = await fetch(`/api/admin/editions/${id}/incremental`, { method: "POST", headers: {
        "Content-Type": "application/json", "x-import-source": source, "x-import-operation": operation,
        ...(operation === "confirm" && preview ? { "x-import-token": preview.token } : {}),
      }, body: raw });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setErrorStage(result.stage === "structure" ? t.structureInvalid : result.stage === "merge" ? t.mergeInvalid : t.confirmationFailed);
        setErrors(result.errors ?? [{ path: "$", message: result.error ?? t.unavailable }]);
        if (operation === "preview" || response.status === 409) setPreview(undefined);
      } else if (operation === "preview") setPreview(result);
      else { setSaved(result); setPreview(undefined); router.refresh(); }
    } catch { setErrorStage(t.confirmationFailed); setErrors([{ path: "$", message: "Impossibile confermare il risultato. Il JSON è ancora qui. Controlla la bozza prima di riprovare." }]); }
    finally { lock.current = false; setPending(false); }
  }
  return <div className="space-y-6 [overflow-wrap:anywhere]">
    <p>{t.help}</p>
    {readingFile && <p role="status"><Spinner />{t.reading}</p>}
    {pending && <p role="status"><Spinner />Verifica e salvataggio in corso…</p>}
    {!saved && <fieldset disabled={pending || readingFile} className="space-y-4">
      <label className="sr-only" htmlFor="incremental-file">{t.file}</label>
      <input ref={fileInput} id="incremental-file" type="file" tabIndex={-1} accept="application/json,.json" className="sr-only" onChange={e => void loadFile(e.target.files?.[0])} />
      <button type="button" className="action-secondary" onClick={() => fileInput.current?.click()}>{t.file}</button>
      <p aria-live="polite">{fileName ?? t.noFile}</p>
      <label className="block" htmlFor="incremental-json">{t.paste}</label>
      <textarea id="incremental-json" ref={paste} value={raw} rows={10} className="w-full rounded border border-stone-500 p-3 text-base" onChange={e => { readVersion.current++; fileReading.current = false; setReadingFile(false); reset(); setRaw(e.target.value); setSource("paste"); setFileName(undefined); if (fileInput.current) fileInput.current.value = ""; }} />
      <button type="button" className="action-primary" disabled={!raw || pending || readingFile || !!preview} onClick={() => void submit("preview")}>{t.preview}</button>
    </fieldset>}
    {!!errors.length && <div role="alert" tabIndex={-1} ref={alert} className="rounded border border-red-700 p-4"><p className="font-bold">{errorStage}</p><ul>{errors.map((e,i) => <li key={i}>{e.path}: {e.message}</li>)}</ul></div>}
    {preview && <div ref={summary} tabIndex={-1} className="space-y-4 rounded border border-primary p-4">
      <h2 className="text-2xl font-bold">{t.title}</h2><p>Gruppo: {preview.title}</p>
      <p>{preview.draftId ? `${t.draft}: revisione ${preview.targetNumber}` : `${t.noDraft} ${preview.targetNumber}`}</p>
      <dl>{(["existing", "incoming", "total"] as const).map(key => <div key={key}><dt className="font-bold">{t[key]}</dt><dd>{preview.summary[key]}</dd></div>)}</dl>
      <p>{t.verbs}: {preview.summary.verbs.join(", ") || t.none}</p><p>{t.tenses}: {preview.summary.tenses.join(", ") || t.none}</p>
      {!!preview.filters?.length && <div><h3 className="font-bold">{t.filtersPreview}</h3><ul>{preview.filters.map(f => <li key={f.key}>{f.label}: {f.values.map(v => f.key === "polarity" && (v === "affirmative" || v === "negative") ? t.polarity[v] : f.key === "category" ? categoryLabel(v) : f.key === "pronounVariant" && Object.hasOwn(PRONOUN_VARIANTS, v) ? PRONOUN_VARIANTS[v as keyof typeof PRONOUN_VARIANTS] : v).join(", ")}</li>)}</ul></div>}
      <p>{t.structure}</p><p>{t.merge}</p>
      {preview.coverage && <AdminConjugationCoverage coverage={preview.coverage} />}
      <p>{preview.publishable ? t.ready : t.incomplete}</p>
      {!!preview.warnings.length && <div><h3 className="font-bold">{t.warnings}</h3><ul>{preview.warnings.map((w,i) => <li key={i}>{w.path}: {w.message}</li>)}</ul></div>}
      <ul>{preview.similarities.map((w,i) => <li key={i}>{w.message}</li>)}</ul>
      <PromptReview proposals={promptProposals(preview.additions)} />
      <p>Per semplificare le nuove domande, modifica il JSON e riapri l’anteprima. L’aggiunta non sostituisce domande esistenti.</p>
      <button type="button" className="action-primary" disabled={pending} onClick={() => void submit("confirm")}>{t.confirm}</button>
      <button type="button" className="action-secondary" disabled={pending} onClick={reset}>{t.cancel}</button>
      <details><summary className="min-h-11 cursor-pointer">Esamina le nuove domande e risposte</summary><ol className="space-y-6">{preview.additions.map(q => <li key={q.id}>
        <p>ID: {q.id}</p><AdminPreviewQuestion question={q} />
        <p>Risposta corretta: {q.type === "text-input" ? q.acceptedAnswers.join(" / ") : q.options.find(o => o.id === q.correctOptionId)?.text}</p>
        {q.explanation && <p>{q.explanation}</p>}
      </li>)}</ol></details>
    </div>}
    {saved && <div className="space-y-4">
      <p role="status">{addedQuestionsIt(saved.inserted)} alla bozza; totale {saved.total}.</p>
      <button className="action-primary" onClick={() => {
        setRaw(""); setSource("paste"); setFileName(undefined); setContinueBatch(true); reset();
      }}>Aggiungi altre domande</button>
      <Link className="action-secondary" href={`/admin/bozze/${saved.id}`}>Esamina la bozza</Link>
    </div>}
    {!pending && <Link className="action-secondary" href={`/admin/versioni/${id}/gestione`}>{saved ? t.back : t.cancel}</Link>}
  </div>;
}
