"use client";
import { Spinner } from "@/components/loading-indicator";
import { AdminNativePublication } from "./admin-native-publication";
import Link from "@/components/page-link";
import { useAdminUnsaved } from "./use-admin-unsaved";
import { adminRequest as request, AdminRequestError, runAdminPages } from "@/lib/admin/scalable-admin-client";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminEditor } from "./admin-editor";
import { AdminPreviewQuestion } from "./admin-preview-question";
import type { AdminQuestionPage, ScalableContext } from "@/lib/admin/scalable-import-model";
import type { ImportedQuestion, ValidationIssue } from "@/lib/validation/import-schema";
import { scalableImportsIt as t, addedQuestionsIt, questionCountIt } from "@/lib/strings/scalable-imports-it";
type Item = AdminQuestionPage["items"][number] & { token: string };
const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 p-3 text-base";
const answers = (q: ImportedQuestion) => q.type === "text-input" ? q.acceptedAnswers.join(" / ") : q.options.find(o => o.id === q.correctOptionId)?.text;
type CopyProgress = { revisionId: string; state: "copying" | "complete"; step: number; generation: number; processed?: number };
export function AdminPagedQuestions({ initial, initialList = "coverage" }: {
  initial: ScalableContext; initialList?: "coverage" | "history";
}) {
  const [context, setContext] = useState(initial);
  const [settingsDirty, setSettingsDirty] = useState(false), [publicationBusy, setPublicationBusy] = useState(false);
  const [preparing, setPreparing] = useState(false), [paused, setPaused] = useState(false);
  const stop = useRef(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [publishedHere, setPublishedHere] = useState(false);

  const [page, setPage] = useState<(Omit<AdminQuestionPage, "items"> & { items: Item[] })>();
  const [reloadPage, setReloadPage] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState(""); const [confirmedSearch, setConfirmedSearch] = useState("");
  const [verb, setVerb] = useState(""); const [filters, setFilters] = useState<Record<string, string>>({});
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Item>(); const [dirty, setDirty] = useState(false);
  const [metadata, setMetadata] = useState<{ items: unknown[]; cursor: string | null }>();
  const [kind, setKind] = useState<string>(initialList); const [filterKey, setFilterKey] = useState<string>();
  const locked = useRef(false), alert = useRef<HTMLParagraphElement>(null);
  const adoption = useRef<string | null>(null);
  const editAttempt = useRef<{ value: string; id: string } | undefined>(undefined);
  const dirtyChange = useCallback((value: boolean) => setDirty(value), []);
  const editor = useRef<HTMLDivElement>(null), searchInput = useRef<HTMLInputElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const returnToQuestion = useRef<string | null>(null);
  const { revisionId, generation, copyState } = context;
  const pageRequest = useMemo(() => ({
    params: { revisionId, generation, cursor, search: confirmedSearch, filters },
    copyState, reloadPage,
  }), [revisionId, generation, cursor, confirmedSearch, filters, copyState, reloadPage]);
  const [completedPageRequest, setCompletedPageRequest] = useState<typeof pageRequest>();
  const loadingPage = pageRequest !== completedPageRequest;
  useAdminUnsaved(dirty || settingsDirty);
  useEffect(() => { stop.current = false; return () => { stop.current = true; }; }, []);
  useEffect(() => { if (selected) editor.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus(); }, [selected]);
  useEffect(() => {
    if (selected || busy || !page || !returnToQuestion.current) return;
    (editButtons.current.get(returnToQuestion.current) ?? searchInput.current)?.focus();
    returnToQuestion.current = null;
  }, [selected, busy, page]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  useEffect(() => {
    if (pageRequest.copyState !== "complete") return;
    let active = true;
    request<Omit<AdminQuestionPage, "items"> & { items: Item[] }>("page", pageRequest.params)
      .then(value => { if (active) setPage(value); })
      .catch(e => { if (active) { setPage(undefined); setError(e.message); } })
      .finally(() => { if (active) setCompletedPageRequest(pageRequest); });
    return () => { active = false; };
  }, [pageRequest]);
  const leave = () => !dirty || window.confirm(t.leave);
  const blocked = busy || publicationBusy || preparing || needsRefresh;
  async function refresh(id = context.revisionId) {
    const next = await request<ScalableContext>("context", { revisionId: id });
    if (next.revisionId === context.revisionId && next.generation !== context.generation) {
      setPage(undefined); setCursor(null); setMetadata(undefined);
    }
    if (context.status === "draft" && next.status === "published") setPublishedHere(true);
    setContext(next); setNeedsRefresh(false);
    return next;
  }
  async function prepare(from: ScalableContext) {
    stop.current = false; setPreparing(true); setPaused(false);
    let target = from;
    try {
      if (target.copyState === "copying") {
        const complete = await runAdminPages(target.step ?? 0, step => request<CopyProgress>("copy", { revisionId: target.revisionId, step }), result => {
          target = { ...target, step: result.step, processed: result.processed ?? target.processed, generation: result.generation, copyState: result.state };
          setContext(target);
        }, result => result.state === "complete", () => stop.current);
        setPaused(!complete);
      }
      await refresh(target.revisionId);
    } catch (error) {
      // A checkpoint can commit even when its response was lost. Keep the last
      // known step and let the existing copy operation replay it on resume.
      if (target.status === "draft" && error instanceof AdminRequestError && [0, 409, 503].includes(error.status)) {
        await refresh(target.revisionId).catch(() => undefined);
      }
      setPaused(true);
      throw error;
    } finally { setPreparing(false); }
  }

  async function perform(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : t.failed); }
    finally { locked.current = false; setBusy(false); }
  }
  async function save(question?: ImportedQuestion, remove = false): Promise<ValidationIssue[] | undefined> {
    if (!selected || publicationBusy || needsRefresh) return;
    const value = JSON.stringify({ question, remove });
    if (editAttempt.current?.value !== value) editAttempt.current = { value, id: crypto.randomUUID() };
    setBusy(true);
    try {
      await request("edit", { revisionId: context.revisionId, groupId: context.groupId, generation: context.generation,
        activeRevisionId: context.activeRevisionId, token: selected.token, operationId: editAttempt.current.id, ...(remove ? { remove: true } : { question }) });
      setDirty(false); setSelected(undefined); setPage(undefined); setCursor(null); editAttempt.current = undefined;
      try { await refresh(); }
      catch { setNeedsRefresh(true); setError("La modifica è stata salvata. Aggiorna i dati della bozza per continuare."); }
    } catch (e) { return [{ path: "$", message: e instanceof Error ? e.message : t.failed }]; }
    finally { setBusy(false); }
  }
  function download(value: unknown, name: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value) + "\n"], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
  }
  const requiresAdoption = context.backend === "legacy" && context.status === "draft";
  async function adoptDraft() {
    adoption.current ??= crypto.randomUUID();
    const next = await request<ScalableContext>("adopt", { revisionId: context.revisionId, generation: context.generation,
      activeRevisionId: context.activeRevisionId, operationId: adoption.current });
    setContext(next);
  }
  const overview = context.overview;
  const publication = overview ? overview.publication : initial.overview?.publication;
  const draftOpen = context.status === "draft" && context.copyState === "complete" && context.transportEnabled && !preparing;
  const readMetadata = (input: unknown) => request<{ items: unknown[]; cursor: string | null }>("metadata", input);
  return <section className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
    <h1 className="text-3xl font-bold">{overview?.groupName ?? context.title}</h1>
    {!context.transportEnabled && <p>{t.inactive}</p>}
    <section aria-label="Situazione del gruppo" className="space-y-2 rounded-xl border border-stone-400 p-4">
      <p>{overview?.category ? `${primaryCategoryLabel(overview.category)} · ` : ""}Gruppo {context.number}</p>
      <p>{publication && overview && overview.visibility !== "published" ? `Nessuna pubblicazione attiva. Ultima revisione: ${publication.number} · ${questionCountIt(publication.count)}` : publication ? `Pubblicazione attiva: revisione ${publication.number} · ${publication.title} · ${questionCountIt(publication.count)}` :
        context.activeRevisionId ? `Pubblicazione attiva${context.revisionId === context.activeRevisionId && context.questionCount !== null ? ` · ${context.questionCount} domande` : " · conteggio non disponibile"}` : "Nessuna pubblicazione attiva."}</p>
      {context.status === "draft" ? <>
        <p><strong>Bozza{overview ? ` · revisione ${overview.revisionNumber}` : ""}</strong> · {context.title}</p>
        {(context.copyState === "complete" || requiresAdoption && context.questionCount !== null) && <p role="status">Domande salvate nella bozza: {context.questionCount ?? "conteggio non disponibile"}</p>}
      </> : <p role="status">{publishedHere ? "Revisione pubblicata. I nuovi tentativi useranno questa revisione." : "Revisione pubblicata: i contenuti sono immutabili."}</p>}
      {overview?.lastBatch && <p>Ultimo lotto confermato: {addedQuestionsIt(overview.lastBatch.inserted)}.</p>}
      {overview?.changes ? <p>{publication ? "Rispetto all’ultima revisione pubblicata" : "Composizione della bozza"}: {overview.changes.added} {overview.changes.added === 1 ? "aggiunta" : "aggiunte"}, {overview.changes.retained} {overview.changes.retained === 1 ? "mantenuta" : "mantenute"}, {overview.changes.modified} {overview.changes.modified === 1 ? "modificata" : "modificate"}, {overview.changes.removed} {overview.changes.removed === 1 ? "rimossa" : "rimosse"}.</p>
        : draftOpen && <p>Il dettaglio delle differenze tra le revisioni non è disponibile.</p>}
      {draftOpen && overview && <p>{overview.validationState === "complete" ? "Bozza validata. La pubblicazione richiede conferma." :
        overview.validationState === "failed" ? "Pubblicazione bloccata. Apri la revisione per vedere cosa manca." : "Bozza da validare prima della pubblicazione."}</p>}
    </section>
    {busy && !preparing && <p role="status"><Spinner />{t.loading}</p>}
    {error && <p ref={alert} tabIndex={-1} role="alert" className="text-red-800">{error}</p>}
    {(error || needsRefresh) && <button className="action-secondary" disabled={busy || preparing || publicationBusy} onClick={() => {
      if (leave()) void perform(async () => {
        setSelected(undefined); setDirty(false);
        await refresh();
        if (cursor) setCursor(null);
        else setReloadPage(current => current + 1);
      });
    }}>Aggiorna i dati della bozza</button>}
    {draftOpen && <Link href={`/admin/importa?gruppo=${context.groupId}`} className="action-secondary">Aggiungi domande da JSON</Link>}
    {requiresAdoption ? <section className="space-y-3" aria-busy={busy}>
      <p>Prepara questa bozza per aggiungere o modificare domande. La bozza conserva le domande e la provenienza.</p>
      <button className="action-primary" disabled={blocked || !context.transportEnabled} onClick={() => void perform(adoptDraft)}>Prepara la bozza</button>
    </section> : preparing || context.copyState !== "complete" ? <section className="space-y-3" aria-busy={preparing}>
      <p role="status">{preparing && <Spinner />}{t.copying}: {context.processed ?? 0} / {context.total ?? 0} domande trasferite.</p>
      {paused && <p role="status">Puoi riprendere la preparazione dall’ultimo avanzamento salvato.</p>}
      {preparing ? <button className="action-secondary" disabled={paused} onClick={() => { stop.current = true; setPaused(true); }}>Interrompi dopo questa pagina</button>
        : <button className="action-primary" disabled={blocked || !context.transportEnabled || !context.operationId || overview?.visibility === "archived"}
          onClick={() => void perform(() => prepare(context))}>{t.resume}</button>}
      {!context.operationId && <p>La preparazione è associata a un altro amministratore.</p>}
    </section> : <>
      <AdminNativePublication key={`${context.revisionId}:${context.generation}:${context.activeRevisionId}`} context={context}
        disabled={blocked || dirty || needsRefresh} onBusy={setPublicationBusy} onDirty={setSettingsDirty} refresh={refresh} />
      <div className="space-y-5">
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (blocked || !leave()) return; setError(""); setPage(undefined); setSelected(undefined); setDirty(false); setCursor(null); setConfirmedSearch(search); setFilters(verb ? { verb } : {}); }}>
        <label htmlFor="bank-search" className="block">{t.search}</label><input ref={searchInput} id="bank-search" className={control} maxLength={120} value={search} onChange={e => setSearch(e.target.value)} />
        <label htmlFor="bank-verb" className="block">Verbo esatto (facoltativo)</label><input id="bank-verb" className={control} value={verb} onChange={e => setVerb(e.target.value)} />
        <button className="action-secondary" disabled={blocked}>Cerca</button>
      </form>
      {!busy && <p role="status">
        {loadingPage && !publicationBusy ? <><Spinner />{t.loading}</> : page ? `Pagina caricata: ${questionCountIt(page.items.length)}.` : ""}
      </p>}
      {!selected && <ol className="space-y-4">{page?.items.map(item => <li key={item.question.id} className="min-w-0 rounded-xl border border-stone-300 p-4">
        <p>ID: {item.question.id}</p><AdminPreviewQuestion question={item.question} position={item.position + 1} />
        <p>Risposte accettate: {answers(item.question)}</p>
        {context.status === "draft" && context.transportEnabled && <button ref={node => { if (node) editButtons.current.set(item.question.id, node); else editButtons.current.delete(item.question.id); }} className="action-secondary" disabled={blocked} onClick={() => { returnToQuestion.current = item.question.id; setSelected(item); editAttempt.current = undefined; }}>{t.edit}</button>}
      </li>)}</ol>}
      {page?.items.length === 0 && <p>{t.empty}</p>}
      {selected && <div ref={editor} className="space-y-5"><AdminEditor key={selected.question.id} id={context.revisionId} version={String(context.generation)}
        initial={{ schemaVersion: 1, quiz: context.quiz, edition: { number: context.number, title: context.title, settings: context.settings }, filters: [], questions: [selected.question] }} itemSave={save} onDirty={dirtyChange} />
        <button className="action-secondary" disabled={blocked} onClick={() => { if (leave()) { setSelected(undefined); setDirty(false); } }}>{t.cancel}</button>
        <button className="action-secondary" disabled={blocked} onClick={() => { if (window.confirm("Rimuovere questa domanda dalla bozza? Le revisioni precedenti restano invariate.")) void perform(async () => { const issues = await save(undefined, true); if (issues) throw new Error(issues[0].message); }); }}>{t.remove}</button></div>}
      <div className="flex flex-wrap gap-3">
        <button className="action-secondary" disabled={blocked || !cursor} onClick={() => { if (leave()) { setError(""); setSelected(undefined); setDirty(false); setPage(undefined); setCursor(null); } }}>{t.first}</button>
        <button className="action-secondary" disabled={blocked || !page?.cursor} onClick={() => { if (leave()) { setError(""); setSelected(undefined); setDirty(false); setCursor(page!.cursor); setPage(undefined); } }}>{t.next}</button>
        <button className="action-secondary" disabled={blocked || !page?.items.length} onClick={() => void perform(async () => {
          const result = await request<{ document: unknown; manifest: unknown }>("export", { revisionId: context.revisionId, generation: context.generation, cursor, search: confirmedSearch, filters });
          download(result.document, `gruppo-${context.groupId}-parte-${page?.items[0].position ?? 0}.json`);
          download(result.manifest, `gruppo-${context.groupId}-manifest-${page?.items[0].position ?? 0}.json`);
        })}>{t.export}</button>
      </div>
      <section className="space-y-3"><h2 className="text-xl font-bold">Informazioni della revisione</h2>
        <label htmlFor="bank-list">Elenco</label><select id="bank-list" className={control} disabled={blocked} value={kind} onChange={e => { setKind(e.target.value); setFilterKey(undefined); setMetadata(undefined); }}>
          <option value="coverage">{t.coverage}</option><option value="definitions">{t.declarations}</option><option value="history">{t.history}</option>
          {kind === "values" && <option value="values">Valori del filtro</option>}
        </select>
        <button className="action-secondary" disabled={blocked} onClick={() => void perform(async () => setMetadata(await readMetadata({ revisionId: context.revisionId, generation: context.generation, kind, ...(filterKey ? { key: filterKey } : {}) })))}>Mostra elenco</button>
        {metadata && <><button className="action-secondary" disabled={blocked} onClick={() => download({ revisionId: context.revisionId, generation: context.generation, kind, key: filterKey, ...metadata }, `informazioni-${kind}-${context.revisionId}.json`)}>Scarica questa pagina di informazioni</button><ul className="space-y-2">{metadata.items.map((item, i) => {
          const row = item as { id?: string; block?: [string, string, string | null]; counts?: Record<string, number>; required?: string[]; title?: string; number?: number; status?: string; label?: string; filter_key?: string; value?: string; display_label?: string };
          return <li key={i} className="space-y-2 rounded border border-stone-300 p-3">
            {row.block ? <><p className="font-semibold">{row.block[0]} · {row.block[1]} {row.block[2] ? `· ${row.block[2] === "affirmative" ? "Affermativo" : "Negativo"}` : ""}</p>
              <ul>{row.required?.map(person => <li key={person}>{person === "single" ? "Forma unica" : person}: {row.counts?.[person] ?? 0} domande{!row.counts?.[person] ? " — da completare" : person === "single" && row.counts[person] !== 1 ? " — conserva una sola domanda" : ""}</li>)}</ul></>
              : row.title ? <><p>Revisione {row.number} · {row.title} · {row.status === "draft" ? "Bozza" : "Pubblicata"}</p>{row.id && <Link prefetch={false} className="action-secondary" href={`/admin/${row.status === "draft" ? "bozze" : "revisioni"}/${row.id}`}>Esamina revisione</Link>}</>
                : <p>{row.display_label ?? row.label ?? row.value}</p>}
            {row.filter_key && row.label && <button className="action-secondary" disabled={blocked} onClick={() => void perform(async () => { setFilterKey(row.filter_key); setKind("values"); setMetadata(await readMetadata({ revisionId: context.revisionId, generation: context.generation, kind: "values", key: row.filter_key })); })}>Mostra valori</button>}
          </li>;
        })}</ul>
          <button className="action-secondary" disabled={blocked || !metadata.cursor} onClick={() => void perform(async () => setMetadata(await readMetadata({ revisionId: context.revisionId, generation: context.generation, kind, ...(filterKey ? { key: filterKey } : {}), cursor: metadata.cursor })))}>{t.next}</button></>}
      </section>
      </div>
    </>}
    <Link className="action-secondary" href={`/admin/versioni/${context.groupId}/gestione`}>Torna alla gestione del gruppo</Link>
  </section>;
}
