"use client";
import { PromptReview } from "@/components/prompt-review";
import type { PromptProposal } from "@/lib/quiz/prompt-normalization";
import { abuseIt } from "@/lib/strings/abuse-it";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { importIt as t } from "@/lib/strings/import-it";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
import type { importReport } from "@/lib/admin/subtopic-import";
import { adminIt } from "@/lib/strings/admin-it";

type Issue = { path: string; message: string };
class ImportFeedback extends Error {}
function answerText(question: QuizImportV1["questions"][number]) {
  return question.type === "text-input" ? question.acceptedAnswers.join("; ")
    : question.options.find(option => option.id === question.correctOptionId)?.text ?? "";
}
export function AdminImport() {
  const router = useRouter();
  const formElement = useRef<HTMLFormElement>(null);
  const previewing = useRef(false);
  const [simplify, setSimplify] = useState(false);
  const [convert, setConvert] = useState(false);
  const [preview, setPreview] = useState<{ data: QuizImportV1; report: ReturnType<typeof importReport>; token: string; proposals?: PromptProposal[]; simplified?: boolean } | null>(null);
  const [detected, setDetected] = useState<{ label: string; count: number }[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const locked = useRef(false);
  const [source, setSource] = useState("paste");
  const [pending, setPending] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true); setIssues([]);
    const form = new FormData(event.currentTarget);
    try {
      const file = form.get("file");
      if (source === "file" && (!(file instanceof File) || !file.size)) throw new ImportFeedback(t.invalid);
      if (source === "file" && (file as File).size > 2097152) throw new ImportFeedback(t.tooLarge);
      const raw = source === "file" ? file as File : String(form.get("json") ?? "");
      const response = await fetch("/api/admin/import", { method: "POST", headers: {
        "Content-Type": "application/json", "X-Import-Prompts": simplify ? "simplify" : "preserve", "X-Import-Action": String(form.get("action")), "X-Import-Source": source,
        ...(previewing.current ? { "X-Import-Preview": "true" } : {}),
        ...(convert ? { "X-Import-Category": String(form.get("destination") ?? ""), "X-Import-Convert": form.get("confirm-conversion") === "on" ? "confirmed" : "" } : {}),
        ...(preview ? { "X-Import-Preview-Token": preview.token } : {}),
      }, body: raw });
      const result = await response.json();
      if (Array.isArray(result.detectedCategories)) setDetected(result.detectedCategories);
      if (response.status === 200 && result.preview === true) { setPreview(result); setQuestionIndex(0); return; }
      if (response.status === 201 && typeof result.id === "string" && /^[a-f0-9-]{36}$/.test(result.id)) {
        router.push(`/admin/bozze/${result.id}`); return;
      }
      if (response.status === 429) throw new ImportFeedback(abuseIt.limited);
      if (response.status === 401 || response.status === 403) throw new ImportFeedback(response.status === 401 ? adminIt.expired : adminIt.denied);
      if ([400, 409, 413, 422].includes(response.status) && Array.isArray(result.errors)) setIssues(result.errors);
      else throw new ImportFeedback(t.unavailable);
    } catch (error) { setIssues([{ path: "$", message: error instanceof ImportFeedback ? error.message : t.unavailable }]); }
    finally { locked.current = false; previewing.current = false; setPending(false); }
  }
  const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3";
  return <form ref={formElement} onChange={event => { if (!(event.target as Element).closest('[aria-label="Anteprima dell’importazione"]')) { setPreview(null); setDetected([]); setIssues([]); } }} onSubmit={submit} className="space-y-6" aria-busy={pending}>
    <p>{t.introduction}</p>
    <div className="space-y-2"><label htmlFor="import-action" className="block font-semibold">{t.action}</label>
      <select id="import-action" name="action" required defaultValue="" disabled={pending} className={control} aria-describedby="action-hint">
        <option value="" disabled>{t.choose}</option><option value="new-edition">{t.newEdition}</option><option value="draft-revision">{t.revision}</option>
      </select><p id="action-hint">{t.actionHint}</p></div>
    <div className="space-y-2"><label htmlFor="import-source" className="block font-semibold">{t.source}</label>
      <select id="import-source" value={source} onChange={(e) => setSource(e.target.value)} disabled={pending} className={control}>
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
      <button type="button" className="action-secondary" disabled={pending} onClick={() => {
        if (!formElement.current?.checkValidity()) { formElement.current?.reportValidity(); return; }
        previewing.current = true; formElement.current.requestSubmit();
      }}>Anteprima dell’importazione</button>
    </section>
    {source === "paste" ? <div className="space-y-2"><label htmlFor="import-json" className="block font-semibold">{t.json}</label>
      <textarea id="import-json" name="json" required rows={12} disabled={pending} className={control} spellCheck={false} /></div>
      : <div className="space-y-2"><label htmlFor="import-file" className="block font-semibold">{t.upload}</label>
        <input id="import-file" name="file" type="file" accept=".json,application/json" required disabled={pending} className={`${control} overflow-hidden`} /></div>}
    {detected.length > 0 && <section aria-label="Categorie originali rilevate"><h2 className="font-semibold">Categorie originali rilevate</h2><ul>{detected.map(item => <li key={item.label}>{item.label}: {item.count} domande</li>)}</ul><p>Controlla che questi argomenti appartengano tutti alla categoria di destinazione prima di confermare la conversione.</p></section>}
    {preview && <section aria-label="Anteprima dell’importazione" className="space-y-4 rounded-xl border border-primary p-4">
      <h2 className="text-xl font-semibold">Controlla l’importazione</h2>
      <p>Categoria: {preview.report.category} · Gruppo: {preview.report.group}</p>
      <p>{preview.report.total} domande · {preview.report.subtopicCount} sottoargomenti</p>
      <p>{preview.report.converted ? "Conversione confermata: le categorie originali diventano sottoargomenti." : "Nessuna conversione necessaria."}</p>
      <ul className="max-h-64 overflow-y-auto">{preview.report.subtopics.map(item => <li key={item.value} className="break-words">{item.label}: {item.count} domande <code>({item.value})</code></li>)}</ul>
      <PromptReview proposals={preview.proposals ?? []} applied={preview.simplified} />
      <p>Domanda {questionIndex + 1} di {preview.data.questions.length}</p>
      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(preview.data.questions[questionIndex].metadata)}</pre>
      <AdminPreviewQuestion key={preview.data.questions[questionIndex].id} question={preview.data.questions[questionIndex]} />
      <p>Risposte corrette: {answerText(preview.data.questions[questionIndex])}</p>
      <p>{preview.data.questions[questionIndex].explanation}</p>
      <div className="flex gap-3"><button type="button" className="action-secondary" disabled={questionIndex === 0} onClick={() => setQuestionIndex(questionIndex - 1)}>Domanda precedente</button><button type="button" className="action-secondary" disabled={questionIndex === preview.data.questions.length - 1} onClick={() => setQuestionIndex(questionIndex + 1)}>Domanda successiva</button></div>
      <p>Il salvataggio crea soltanto una bozza. La pubblicazione richiede un’azione separata.</p>
    </section>}
    {issues.length > 0 && <div role="alert" className="space-y-2 rounded-xl border border-red-700 p-4"><ul className="space-y-2">
      {issues.map((issue, i) => <li key={i} className="break-words"><code>{issue.path}</code>: {issue.message}</li>)}
    </ul></div>}
    <button type="submit" className="action-primary" disabled={pending || (simplify && !preview)}>{pending ? t.saving : t.save}</button>
  </form>;
}
