"use client";
import { AdminNativePublication } from "./admin-native-publication";
import { JsonFileInput } from "./json-file-input";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminEditor } from "./admin-editor";
import { AdminPreviewQuestion } from "./admin-preview-question";
import type { AdminQuestionPage, ScalableContext } from "@/lib/admin/scalable-import-model";
import type { ImportedQuestion, ValidationIssue } from "@/lib/validation/import-schema";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
type Item = AdminQuestionPage["items"][number] & { token: string };
const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base";
const answers = (q: ImportedQuestion) => q.type === "text-input" ? q.acceptedAnswers.join(" / ") : q.options.find(o => o.id === q.correctOptionId)?.text;
async function request(operation: string, input: unknown) {
  let response: Response;
  try { response = await fetch("/api/admin/scalable", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-operation": operation }, body: JSON.stringify(input) }); }
  catch { throw new Error(t.failed); }
  let data;
  try { data = await response.json(); } catch { throw new Error(t.failed); }
  if (!response.ok) {
    const error = new Error(response.status === 429 ? "Troppe richieste. Attendi e riprova la stessa operazione." : data.errors?.[0]?.message ?? t.failed);
    throw error;
  }
  return data;
}
export function AdminPagedQuestions({ initial, initialList = "coverage" }: { initial: ScalableContext; initialList?: "coverage" | "history" }) {
  const [context, setContext] = useState(initial);
  const [page, setPage] = useState<(Omit<AdminQuestionPage, "items"> & { items: Item[] })>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState(""); const [confirmedSearch, setConfirmedSearch] = useState("");
  const [verb, setVerb] = useState(""); const [filters, setFilters] = useState<Record<string, string>>({});
  const [error, setError] = useState(""); const [busy, setBusy] = useState(initial.copyState === "complete");
  const [selected, setSelected] = useState<Item>(); const [dirty, setDirty] = useState(false);
  const [metadata, setMetadata] = useState<{ items: unknown[]; cursor: string | null }>();
  const [kind, setKind] = useState<string>(initialList); const [filterKey, setFilterKey] = useState<string>();
  const locked = useRef(false), serial = useRef(0), alert = useRef<HTMLParagraphElement>(null);
  const adoption = useRef<string | null>(null);
  const editAttempt = useRef<{ value: string; id: string } | undefined>(undefined);
  const dirtyChange = useCallback((value: boolean) => setDirty(value), []);
  const editor = useRef<HTMLDivElement>(null), searchInput = useRef<HTMLInputElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnToQuestion = useRef<string | null>(null);
  useEffect(() => { if (selected) editor.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus(); }, [selected]);
  useEffect(() => {
    if (selected || busy || !page || !returnToQuestion.current) return;
    (editButtons.current.get(returnToQuestion.current) ?? searchInput.current)?.focus();
    returnToQuestion.current = null;
  }, [selected, busy, page]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  useEffect(() => {
    if (context.copyState !== "complete") return;
    let active = true; const version = ++serial.current;
    request("page", { revisionId: context.revisionId, generation: context.generation, cursor, search: confirmedSearch, filters })
      .then(value => { if (active && version === serial.current) setPage(value); })
      .catch(e => { if (active) { setPage(undefined); setError(e.message); } })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [context, cursor, confirmedSearch, filters]);
  const leave = () => !dirty || window.confirm(t.leave);
  async function perform(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : t.failed); }
    finally { locked.current = false; setBusy(false); }
  }
  async function save(question?: ImportedQuestion, remove = false): Promise<ValidationIssue[] | undefined> {
    if (!selected) return;
    const value = JSON.stringify({ question, remove });
    if (editAttempt.current?.value !== value) editAttempt.current = { value, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const result = await request("edit", { revisionId: context.revisionId, groupId: context.groupId, generation: context.generation,
        activeRevisionId: context.activeRevisionId, token: selected.token, operationId: editAttempt.current.id, ...(remove ? { remove: true } : { question }) });
      setDirty(false); setSelected(undefined); setPage(undefined); setCursor(null); setContext({ ...context, generation: result.generation, questionCount: remove ? Math.max(0, (context.questionCount ?? 1) - 1) : context.questionCount }); editAttempt.current = undefined;
    } catch (e) { return [{ path: "$", message: e instanceof Error ? e.message : t.failed }]; }
    finally { setBusy(false); }
  }
  function download(value: unknown, name: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value) + "\n"], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
  }
  if (context.backend === "legacy" && context.status === "draft") return <section className="space-y-4" aria-busy={busy}>
    <h1 className="text-3xl font-bold">{context.title}</h1>
    <p>Prepara questa bozza per modificarla e verificarla nel nuovo archivio. Le domande e la provenienza vengono conservate.</p>
    {error && <p ref={alert} tabIndex={-1} role="alert">{error}</p>}
    <button className="action-primary" disabled={busy || !context.transportEnabled} onClick={() => void perform(async () => {
      adoption.current ??= crypto.randomUUID();
      setContext(await request("adopt", { revisionId: context.revisionId, generation: context.generation,
        activeRevisionId: context.activeRevisionId, operationId: adoption.current }));
    })}>Prepara la bozza</button>
  </section>;
  return <section className="min-w-0 space-y-5 [overflow-wrap:anywhere]" aria-busy={busy}>
    <h1 className="text-3xl font-bold">{t.title} · {context.title}</h1>
    {!context.transportEnabled && <p>{t.inactive}</p>}<p role="status">{context.status === "published" ? "Revisione pubblicata: i contenuti sono immutabili." : context.copyState === "complete" ? t.unpublished : `${t.copying}: ${context.processed ?? 0} / ${context.total ?? 0}`}</p>
    {busy && <p role="status">{t.loading}</p>}
    {error && <p ref={alert} tabIndex={-1} role="alert" className="text-red-800">{error}</p>}
    {error && <button className="action-secondary" disabled={busy} onClick={() => { if (leave()) void perform(async () => { setSelected(undefined); setDirty(false); setCursor(null); setPage(undefined); setContext(await request("context", { revisionId: context.revisionId })); }); }}>Aggiorna i dati della bozza</button>}
    <AdminNativePublication key={`${context.revisionId}:${context.generation}`} context={context} disabled={busy || dirty} />
    {context.copyState !== "complete" ? <button className="action-primary" disabled={busy || !context.operationId || !context.transportEnabled} onClick={() => void perform(async () => {
      const result = await request("copy", { revisionId: context.revisionId, step: context.step });
      setContext({ ...context, step: result.step, processed: result.processed, generation: result.generation, copyState: result.state });
    })}>{t.resume}</button> : <>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (busy || !leave()) return; setBusy(true); setError(""); setPage(undefined); setSelected(undefined); setDirty(false); setCursor(null); setConfirmedSearch(search); setFilters(verb ? { verb } : {}); }}>
        <label htmlFor="bank-search" className="block">{t.search}</label><input ref={searchInput} id="bank-search" className={control} maxLength={120} value={search} onChange={e => setSearch(e.target.value)} />
        <label htmlFor="bank-verb" className="block">Verbo esatto (facoltativo)</label><input id="bank-verb" className={control} value={verb} onChange={e => setVerb(e.target.value)} />
        <button className="action-secondary" disabled={busy}>Cerca</button>
      </form>
      <p role="status">Domande nel gruppo: {context.questionCount ?? 0}</p>
      <p role="status">{busy ? t.loading : page ? `Pagina caricata: ${page.items.length} domande.` : ""}</p>
      {!selected && <ol className="space-y-4">{page?.items.map(item => <li key={item.question.id} className="min-w-0 rounded-xl border border-stone-300 p-4">
        <p>ID: {item.question.id}</p><AdminPreviewQuestion question={item.question} position={item.position + 1} />
        <p>Risposte accettate: {answers(item.question)}</p>
        {context.status === "draft" && context.transportEnabled && <button ref={node => { if (node) editButtons.current.set(item.question.id, node); else editButtons.current.delete(item.question.id); }} className="action-secondary" disabled={busy} onClick={() => { returnToQuestion.current = item.question.id; setSelected(item); editAttempt.current = undefined; }}>{t.edit}</button>}
      </li>)}</ol>}
      {page?.items.length === 0 && <p>{t.empty}</p>}
      {selected && <div ref={editor} className="space-y-5"><AdminEditor key={selected.question.id} id={context.revisionId} version={String(context.generation)}
        initial={{ schemaVersion: 1, quiz: context.quiz, edition: { number: context.number, title: context.title, settings: context.settings }, filters: [], questions: [selected.question] }} itemSave={save} onDirty={dirtyChange} />
        <button className="action-secondary" disabled={busy} onClick={() => { if (leave()) { setSelected(undefined); setDirty(false); } }}>{t.cancel}</button>
        <button className="action-secondary" disabled={busy} onClick={() => { if (window.confirm("Rimuovere questa domanda dalla bozza? Le revisioni precedenti restano invariate.")) void perform(async () => { const issues = await save(undefined, true); if (issues) throw new Error(issues[0].message); }); }}>{t.remove}</button></div>}
      <div className="flex flex-wrap gap-3">
        <button className="action-secondary" disabled={busy || !cursor} onClick={() => { if (leave()) { setBusy(true); setError(""); setSelected(undefined); setPage(undefined); setCursor(null); } }}>{t.first}</button>
        <button className="action-secondary" disabled={busy || !page?.cursor} onClick={() => { if (leave()) { setBusy(true); setError(""); setSelected(undefined); setCursor(page!.cursor); setPage(undefined); } }}>{t.next}</button>
        <button className="action-secondary" disabled={busy || !page?.items.length} onClick={() => void perform(async () => {
          const result = await request("export", { revisionId: context.revisionId, generation: context.generation, cursor, search: confirmedSearch, filters });
          download(result.document, `gruppo-${context.groupId}-parte-${page?.items[0].position ?? 0}.json`);
          download(result.manifest, `gruppo-${context.groupId}-manifest-${page?.items[0].position ?? 0}.json`);
        })}>{t.export}</button>
      </div>
      <section className="space-y-3"><h2 className="text-xl font-bold">Informazioni della revisione</h2>
        <label htmlFor="bank-list">Elenco</label><select id="bank-list" className={control} disabled={busy} value={kind} onChange={e => { setKind(e.target.value); setFilterKey(undefined); setMetadata(undefined); }}>
          <option value="coverage">{t.coverage}</option><option value="definitions">{t.declarations}</option><option value="history">{t.history}</option>
          {kind === "values" && <option value="values">Valori del filtro</option>}
        </select>
        <button className="action-secondary" disabled={busy} onClick={() => void perform(async () => setMetadata(await request("metadata", { revisionId: context.revisionId, generation: context.generation, kind, ...(filterKey ? { key: filterKey } : {}) })))}>Mostra elenco</button>
        {metadata && <><button className="action-secondary" disabled={busy} onClick={() => download({ revisionId: context.revisionId, generation: context.generation, kind, key: filterKey, ...metadata }, `informazioni-${kind}-${context.revisionId}.json`)}>Scarica questa pagina di informazioni</button><ul className="space-y-2">{metadata.items.map((item, i) => {
          const row = item as { id?: string; block?: [string, string, string | null]; counts?: Record<string, number>; required?: string[]; title?: string; number?: number; status?: string; label?: string; filter_key?: string; value?: string; display_label?: string };
          return <li key={i} className="space-y-2 rounded border border-stone-300 p-3">
            {row.block ? <><p className="font-semibold">{row.block[0]} · {row.block[1]} {row.block[2] ? `· ${row.block[2] === "affirmative" ? "Affermativo" : "Negativo"}` : ""}</p>
              <ul>{row.required?.map(person => <li key={person}>{person === "single" ? "Forma unica" : person}: {row.counts?.[person] ?? 0} domande{!row.counts?.[person] ? " — da completare" : person === "single" && row.counts[person] !== 1 ? " — conserva una sola domanda" : ""}</li>)}</ul></>
              : row.title ? <><p>Revisione {row.number} · {row.title} · {row.status === "draft" ? "Bozza" : "Pubblicata"}</p>{row.id && <a className="action-secondary" href={`/admin/${row.status === "draft" ? "bozze" : "revisioni"}/${row.id}`} onClick={e => { if (!leave()) e.preventDefault(); }}>Esamina revisione</a>}</>
                : <p>{row.display_label ?? row.label ?? row.value}</p>}
            {row.filter_key && row.label && <button className="action-secondary" disabled={busy} onClick={() => void perform(async () => { setFilterKey(row.filter_key); setKind("values"); setMetadata(await request("metadata", { revisionId: context.revisionId, generation: context.generation, kind: "values", key: row.filter_key })); })}>Mostra valori</button>}
          </li>;
        })}</ul>
          <button className="action-secondary" disabled={busy || !metadata.cursor} onClick={() => void perform(async () => setMetadata(await request("metadata", { revisionId: context.revisionId, generation: context.generation, kind, ...(filterKey ? { key: filterKey } : {}), cursor: metadata.cursor })))}>{t.next}</button></>}
      </section>
      {context.status === "draft" && context.transportEnabled && <AdminBatchImport context={context} onSaved={() => { void perform(async () => { setCursor(null); setContext(await request("context", { revisionId: context.revisionId })); }); }} />}
    </>}
  </section>;
}

function AdminBatchImport({ context, onSaved }: { context: ScalableContext; onSaved: (generation: number) => void }) {
  const [raw, setRaw] = useState(""); const [origin, setOrigin] = useState("paste");
  const [operationId, setOperationId] = useState("");
  const [preview, setPreview] = useState<{ token: string; incoming: number; warnings: ValidationIssue[]; items: ImportedQuestion[]; warningAfter?: number | null }>();
  const [incomingAfter, setIncomingAfter] = useState(0);
  const [errors, setErrors] = useState<ValidationIssue[]>([]); const [busy, setBusy] = useState(false);
  const lock = useRef(false); const alert = useRef<HTMLDivElement>(null);
  const storageKey = `iip-batch-operation:${context.groupId}:${context.revisionId}`;
  const resumed = useRef(false);
  useEffect(() => { if (errors.length) alert.current?.focus(); }, [errors]);
  const intent = { groupId: context.groupId, revisionId: context.revisionId, generation: context.generation, activeRevisionId: context.activeRevisionId, operationId, origin, raw };
  async function execute(confirm = false) {
    if (lock.current) return; lock.current = true; setBusy(true); setErrors([]);
    try {
      const result = await request(confirm ? "confirm" : "preview", confirm ? { intent, token: preview?.token } : intent);
      if (result.success === false) { setErrors(result.errors); return; }
      if (confirm) { onSaved(result.generation); setRaw(""); setPreview(undefined); setOperationId(crypto.randomUUID()); }
      else {
        setPreview(result); setIncomingAfter(0);
        // Only an operation identifier is retained; never raw content or keys.
        try { sessionStorage.setItem(storageKey, operationId); } catch { /* Status remains available by the displayed ID. */ }
      }
    } catch (e) { setErrors([{ path: "$", message: e instanceof Error ? e.message : t.failed }]); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="min-w-0 space-y-4" aria-busy={busy}><h2 className="text-2xl font-bold">Aggiungi domande da JSON</h2>
    <p className="break-all">{t.operation}: {operationId || "Scegli il JSON per iniziare"}</p>
    <button className="action-secondary" disabled={busy} onClick={() => {
      let saved: string | null = null;
      try { saved = sessionStorage.getItem(storageKey); } catch { /* Private browsing may refuse storage. */ }
      if (!saved || !/^[0-9a-f-]{36}$/.test(saved)) { setErrors([{ path: "$", message: "Nessuna operazione da riprendere in questa scheda." }]); return; }
      setOperationId(saved); resumed.current = true;
      if (lock.current) return; lock.current = true; setBusy(true);
      request("status", { groupId: context.groupId, operationId: saved }).then(result => {
        if (result.state === "committed") { onSaved(result.generation); setRaw(""); setPreview(undefined); setErrors([]); }
      }).catch(() => setErrors([{ path: "$", message: "Lotto non confermato. Riseleziona lo stesso JSON e riapri l’anteprima; nessun contenuto è conservato nella scheda." }]))
        .finally(() => { lock.current = false; setBusy(false); });
    }}>Controlla l’ultimo lotto in questa scheda</button>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <label htmlFor="batch-file" className="block">{t.file}</label><JsonFileInput id="batch-file" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]; if (!file) return;
        if (file.size > 2097152) { setErrors([{ path: "$", message: t.large }]); return; }
        setBusy(true); lock.current = true;
        file.arrayBuffer().then(buffer => { setRaw(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer)); setOrigin("file"); setPreview(undefined); if (!resumed.current) setOperationId(crypto.randomUUID()); })
          .catch(() => setErrors([{ path: "$", message: t.invalid }])).finally(() => { setBusy(false); lock.current = false; });
      }} />
      <label htmlFor="batch-json" className="block">{t.paste}</label><textarea id="batch-json" rows={6} className={control} value={raw} onChange={e => { setRaw(e.target.value); setOrigin("paste"); setPreview(undefined); setErrors([]); if (!resumed.current) setOperationId(crypto.randomUUID()); }} />
      <button className="action-secondary" onClick={() => { resumed.current = false; setOperationId(crypto.randomUUID()); setPreview(undefined); setErrors([]); }}>Nuova operazione di importazione</button>
      <button className="action-primary" disabled={!raw} onClick={() => void execute()}>{t.preview}</button>
    </fieldset>
    {busy && <p role="status">{t.pending}</p>}
    {!!errors.length && <div role="alert" ref={alert} tabIndex={-1}>{errors.map((e, i) => <p key={i}>{e.path}: {e.message}</p>)}</div>}
    {preview && <div className="space-y-3"><p role="status">Nuove domande: {preview.incoming}. La pubblicazione richiede una validazione separata.</p>
      <ul>{preview.warnings.map((w, i) => <li key={i}>{w.path}: {w.message}</li>)}</ul>
      <details><summary className="min-h-11">{t.details} ({incomingAfter + 1}–{incomingAfter + preview.items.length})</summary>{preview.items.map(q => <div key={q.id} className="space-y-2 py-3"><AdminPreviewQuestion question={q} /><p>Risposte accettate: {answers(q)}</p>{q.explanation && <p>Spiegazione: {q.explanation}</p>}</div>)}</details>
      <button className="action-secondary" disabled={busy || incomingAfter + preview.items.length >= preview.incoming} onClick={() => {
        if (lock.current) return; lock.current = true; setBusy(true);
        request("incoming", { intent, token: preview.token, after: incomingAfter + preview.items.length }).then(result => { setPreview({ ...preview, items: result.items }); setIncomingAfter(incomingAfter + preview.items.length); })
          .catch(e => setErrors([{ path: "$", message: e.message }])).finally(() => { lock.current = false; setBusy(false); });
      }}>Altre nuove domande</button>
      {preview.warningAfter !== null && preview.warningAfter !== undefined && <button className="action-secondary" disabled={busy} onClick={() => {
        if (lock.current) return; lock.current = true; setBusy(true);
        request("warnings", { intent, token: preview.token, after: preview.warningAfter }).then(result => setPreview({ ...preview, warnings: [...result.errors, ...result.warnings], warningAfter: result.after }))
          .catch(e => setErrors([{ path: "$", message: e.message }])).finally(() => { lock.current = false; setBusy(false); });
      }}>Altri avvisi</button>}
      <button className="action-primary" disabled={busy} onClick={() => void execute(true)}>{errors.length ? t.retry : t.confirm}</button>
    </div>}
  </section>;
}
