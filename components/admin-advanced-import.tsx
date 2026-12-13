"use client";
import { Spinner } from "@/components/loading-indicator";
import { PromptReview } from "@/components/prompt-review";
import { JsonFileInput } from "@/components/json-file-input";
import type { PromptProposal } from "@/lib/quiz/prompt-normalization";
import { abuseIt } from "@/lib/strings/abuse-it";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { importIt as t } from "@/lib/strings/import-it";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
import type { importReport } from "@/lib/admin/subtopic-import";
import { useAdminUnsaved } from "./use-admin-unsaved";
import { adminIt } from "@/lib/strings/admin-it";

type Issue = { path: string; message: string };
class ImportFeedback extends Error {}
function answerText(question: QuizImportV1["questions"][number]) {
  return question.type === "text-input" ? question.acceptedAnswers.join("; ")
    : question.options.find(option => option.id === question.correctOptionId)?.text ?? "";
}
export function AdminAdvancedImport() {
  const router = useFeedbackRouter();
  const [dirty, setDirty] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [action, setAction] = useState("");
  const [replacement, setReplacement] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null), previewRef = useRef<HTMLElement>(null);
  useAdminUnsaved(dirty);
  const [simplify, setSimplify] = useState(false);
  const [convert, setConvert] = useState(false);
  const [preview, setPreview] = useState<{ data: QuizImportV1; report: ReturnType<typeof importReport>; token: string; warnings?: Issue[]; proposals?: PromptProposal[]; simplified?: boolean } | null>(null);
  const [detected, setDetected] = useState<{ label: string; count: number }[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const locked = useRef(false);
  const [source, setSource] = useState("paste");
  const [pending, setPending] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  useEffect(() => { if (issues.length) errorRef.current?.focus(); }, [issues]);
  useEffect(() => { if (preview) previewRef.current?.focus(); }, [preview]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true); setIssues([]);
    const form = new FormData(event.currentTarget);
    const previewRequest = !preview;
    try {
      const file = form.get("file");
      if (source === "file" && (!(file instanceof File) || !file.size)) throw new ImportFeedback(t.invalid);
      if (source === "file" && (file as File).size > 2097152) throw new ImportFeedback(t.tooLarge);
      const raw = source === "file" ? file as File : String(form.get("json") ?? "");
      if (!previewRequest && action === "draft-revision" && !replacement) throw new ImportFeedback("Conferma la sostituzione delle domande nella nuova bozza.");
      const response = await fetch("/api/admin/import", { method: "POST", signal: AbortSignal.timeout(100_000), headers: {
        "Content-Type": "application/json", "X-Import-Prompts": simplify ? "simplify" : "preserve", "X-Import-Action": String(form.get("action")), "X-Import-Source": source,
        ...(previewRequest ? { "X-Import-Preview": "true" } : {}),
        ...(convert ? { "X-Import-Category": String(form.get("destination") ?? ""), "X-Import-Convert": form.get("confirm-conversion") === "on" ? "confirmed" : "" } : {}),
        ...(uncertain && !previewRequest ? { "X-Import-Recover": "1" } : {}),
        ...(preview ? { "X-Import-Preview-Token": preview.token } : {}),
      }, body: raw });
      const result = await response.json();
      if (Array.isArray(result.detectedCategories)) setDetected(result.detectedCategories);
      if (response.status === 200 && result.preview === true) { setPreview(result); setQuestionIndex(0); return; }
      if (response.status === 201 && typeof result.id === "string" && /^[a-f0-9-]{36}$/.test(result.id)) {
        setDirty(false); setUncertain(false);
        router.push(`/admin/bozze/${result.id}`); return;
      }
      if (response.status >= 500 && !previewRequest) setUncertain(true);
      if (response.status === 429) throw new ImportFeedback(abuseIt.limited);
      if (response.status === 401 || response.status === 403) throw new ImportFeedback(response.status === 401 ? adminIt.expired : adminIt.denied);
      if ([400, 409, 413, 422].includes(response.status) && Array.isArray(result.errors)) setIssues(result.errors);
      else throw new ImportFeedback(t.unavailable);
    } catch (error) {
      if (!(error instanceof ImportFeedback) && !previewRequest) setUncertain(true);
      setIssues([{ path: "$", message: error instanceof ImportFeedback ? error.message : t.unavailable }]); }
    finally { locked.current = false; setPending(false); }
  }
  const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3 text-base";
  return <form onChange={event => { if (!(event.target as Element).closest('[aria-label="Anteprima dell’importazione"]')) { setPreview(null); setDetected([]); setIssues([]); setUncertain(false); } }} onSubmit={submit} className="space-y-6" aria-busy={pending}>
    <p>{t.introduction}</p>
    <p>Per aggiungere domande a un gruppo esistente, apri quel gruppo nell’amministrazione e continua dalla sua bozza.</p>
    <div className="space-y-2"><label htmlFor="import-action" className="block font-semibold">{t.action}</label>
      <select id="import-action" name="action" required value={action} onChange={(event) => {
        setAction(event.target.value); setReplacement(false);
      }} disabled={pending} className={control} aria-describedby="action-hint">
        <option value="" disabled>{t.choose}</option><option value="new-edition">{t.newEdition}</option><option value="draft-revision">Sostituzione in una nuova bozza</option>
      </select><p id="action-hint">{t.actionHint}</p>
      {action === "draft-revision" && <p>Il JSON sostituirà tutte le domande nella nuova bozza. La pubblicazione attiva e i tentativi precedenti restano invariati.</p>}
    </div>
    <div className="space-y-2"><label htmlFor="import-source" className="block font-semibold">{t.source}</label>
      <select id="import-source" value={source} onChange={(e) => {
      if (!dirty || window.confirm("Vuoi cambiare origine e scartare il JSON selezionato?")) { setSource(e.target.value); setDirty(false); }
    }} disabled={pending} className={control}>
        <option value="paste">{t.paste}</option><option value="file">{t.file}</option>
      </select></div>
    <section className="space-y-3 rounded-xl border border-stone-300 p-4" aria-label="Conversione facoltativa">
      <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-11 w-11 shrink-0" checked={convert} disabled={pending} onChange={event => setConvert(event.target.checked)} />Converti categorie precedenti in sottoargomenti</label>
      {convert && <>
        <label htmlFor="import-destination" className="block font-semibold">Categoria di destinazione</label>
        <input id="import-destination" name="destination" className={control} placeholder="preposizioni" disabled={pending} />
        <label className="flex min-h-12 items-center gap-3"><input type="checkbox" name="confirm-conversion" className="h-11 w-11 shrink-0" disabled={pending} />Confermo che tutte le categorie originali sono sottoargomenti della categoria di destinazione</label>
        <p>La conversione cambia solo category e aggiunge subtopic. Risposte, spiegazioni e domande restano conservate. Controlla l’anteprima prima di salvare.</p>
      </>}
      <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-11 w-11 shrink-0" checked={simplify} disabled={pending} onChange={event => setSimplify(event.target.checked)} />Propongo di semplificare le istruzioni ridondanti</label>
      <p>I testi originali sono conservati per impostazione predefinita. Se selezioni la semplificazione, apri l’anteprima e controlla le modifiche prima di salvare. Le istruzioni ambigue restano invariate.</p>
    </section>
    {source === "paste" ? <div className="space-y-2"><label htmlFor="import-json" className="block font-semibold">{t.json}</label>
      <textarea id="import-json" name="json" required rows={12} disabled={pending} className={control} spellCheck={false} onChange={event => setDirty(!!event.target.value)} /></div>
      : <div className="space-y-2"><label htmlFor="import-file" className="block font-semibold">{t.upload}</label>
        <JsonFileInput id="import-file" name="file" required disabled={pending} onChange={event => setDirty(!!event.target.files?.length)} /></div>}
    {detected.length > 0 && <section aria-label="Categorie originali rilevate"><h2 className="font-semibold">Categorie originali rilevate</h2><ul>{detected.map(item => <li key={item.label}>{item.label}: {item.count} domande</li>)}</ul><p>Controlla che questi argomenti appartengano tutti alla categoria di destinazione prima di confermare la conversione.</p></section>}
    {preview && <section ref={previewRef} tabIndex={-1} aria-label="Anteprima dell’importazione" className="space-y-4 rounded-xl border border-primary p-4">
      <h2 className="text-xl font-semibold">Controlla l’importazione</h2>
      <p>Categoria: {preview.report.category} · Gruppo {preview.data.edition.number} · {preview.report.group}</p>
      <p>{preview.report.total} domande · {preview.report.subtopicCount} sottoargomenti</p>
      <p>{preview.report.converted ? "Conversione confermata: le categorie originali diventano sottoargomenti." : "Nessuna conversione necessaria."}</p>
      <ul className="max-h-64 overflow-y-auto">{preview.report.subtopics.map(item => <li key={item.value} className="break-words">{item.label}: {item.count} domande <code>({item.value})</code></li>)}</ul>
      {!!preview.warnings?.length && <details>
        <summary className="min-h-11">Avvisi da esaminare prima della pubblicazione</summary>
        <ul className="list-disc pl-5">{preview.warnings.slice(0, 20).map((issue, index) => <li key={index}>{issue.path}: {issue.message}</li>)}</ul>
        {preview.warnings.length > 20 && <p>Altri avvisi sono disponibili dopo la validazione della bozza.</p>}
      </details>}
      <PromptReview proposals={preview.proposals ?? []} applied={preview.simplified} />
      <p>Domanda {questionIndex + 1} di {preview.data.questions.length}</p>
      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(preview.data.questions[questionIndex].metadata)}</pre>
      <AdminPreviewQuestion key={preview.data.questions[questionIndex].id} question={preview.data.questions[questionIndex]} />
      <p>Risposte corrette: {answerText(preview.data.questions[questionIndex])}</p>
      <p>{preview.data.questions[questionIndex].explanation}</p>
      <div className="flex flex-wrap gap-3"><button type="button" className="action-secondary" disabled={questionIndex === 0} onClick={() => setQuestionIndex(questionIndex - 1)}>Domanda precedente</button><button type="button" className="action-secondary" disabled={questionIndex === preview.data.questions.length - 1} onClick={() => setQuestionIndex(questionIndex + 1)}>Domanda successiva</button></div>
      <p>Il salvataggio crea soltanto una bozza. La pubblicazione richiede un’azione separata.</p>
      {action === "draft-revision" && <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={replacement} onChange={event => setReplacement(event.target.checked)} className="h-5 w-5 shrink-0" />
        Confermo la sostituzione di tutte le domande nella nuova bozza.
      </label>}
    </section>}
    {issues.length > 0 && <div role="alert" ref={errorRef} tabIndex={-1} className="space-y-2 rounded-xl border border-red-700 p-4"><ul className="space-y-2">
      {issues.map((issue, i) => <li key={i} className="break-words"><code>{issue.path}</code>: {issue.message}</li>)}
    </ul></div>}
    {uncertain && <p role="status">Il salvataggio potrebbe essere riuscito. Riprova con lo stesso JSON e le stesse scelte oppure controlla il gruppo nell’amministrazione.</p>}
    <button type="submit" className="action-primary" disabled={pending || (!!preview && action === "draft-revision" && !replacement)}>{pending && <Spinner />}{pending ? t.saving : !preview ? "Anteprima dell’importazione" : t.save}</button>
  </form>;
}
