"use client";

import { Spinner } from "@/components/loading-indicator";
import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { compactStudyForms, studyAnswerStatus, type StudyData, type StudySlot, type StudyTable } from "@/lib/study/conjugations";
import { studyIt as t } from "@/lib/strings/study-it";

type Selection = { verbs: string[]; tenses: string[] };
export type StudyGroup = { verb: string; tables: StudyTable[] };
const ordered = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, "it"));
const selectionKey = (selection: Selection) => JSON.stringify([ordered(selection.verbs), ordered(selection.tenses)]);
const selectedCount = (count: number) => `${count} ${count === 1 ? "selezionato" : "selezionati"}`;
const countForms = (groups: StudyGroup[]) => groups.reduce((total, group) => total + group.tables.reduce((n, table) => n + table.slots.length, 0), 0);

async function fetchStudy(verb: string, tenses: string[], signal: AbortSignal): Promise<StudyData> {
  const params = new URLSearchParams();
  if (verb) params.set("verb", verb);
  for (const tense of tenses) params.append("tense", tense);
  const response = await fetch(`/api/studio/coniugazioni?${params}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(t.unavailable);
  return response.json();
}

/** One transport queue survives preview generations. Abort removes waiting jobs,
 * but an active slot is released only when fetch AND response parsing settle.
 * Transport settlement does not prove cancellation of server-side processing. */
function createStudyRequestQueue() {
  let active = 0;
  const waiting: { signal: AbortSignal; start: () => void; cancel: () => void }[] = [];
  function pump() {
    while (active < 4 && waiting.length) {
      const job = waiting.shift()!;
      job.signal.removeEventListener("abort", job.cancel);
      if (job.signal.aborted) { job.cancel(); continue; }
      active++;
      job.start();
    }
  }
  return (verb: string, tenses: string[], signal: AbortSignal): Promise<StudyData> => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
    const job = {
      signal,
      cancel: () => {
        const index = waiting.indexOf(job);
        if (index !== -1) waiting.splice(index, 1);
        reject(new DOMException("Aborted", "AbortError"));
      },
      start: () => {
        void fetchStudy(verb, tenses, signal).then(resolve, reject).finally(() => { active--; pump(); });
      },
    };
    waiting.push(job);
    signal.addEventListener("abort", job.cancel, { once: true });
    pump();
  });
}

function ExpectedForms({ verb, table, slot }: { verb: string; table: StudyTable; slot: StudySlot }) {
  const forms = compactStudyForms(verb, table.tense, slot);
  return <>{forms.primary.join(" · ")}{forms.rare.map((form, index) => <span key={form}>
    {forms.primary.length || index ? " · " : ""}{form} <span className="text-sm">({t.rare})</span>
  </span>)}</>;
}

function StudyResultIcon({ status }: { status: "correct" | "incorrect" | "empty" }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
    className={`mr-1 inline-block h-5 w-5 align-[-0.2em] ${status === "correct" ? "text-green-800" : status === "incorrect" ? "text-red-800" : "text-stone-600"}`}>
    <path d={status === "correct" ? "M5 12l4 4L19 6" : status === "incorrect" ? "M6 6l12 12M18 6L6 18" : "M5 12h14"} />
  </svg>;
}

/** Uncontrolled editing avoids rendering every answer row on each keystroke. */
export const StudySession = memo(function StudySession({ groups, onDirty }: { groups: StudyGroup[]; onDirty?: (dirty: boolean) => void }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const verify = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const dirty = useRef(false);
  const filledInputs = useRef(new Set<string>());
  const [answers, setAnswers] = useState<string[] | null>(null);
  const [generation, setGeneration] = useState(0);
  const slots = groups.flatMap(group => group.tables.flatMap(table => table.slots));
  const counts = { correct: 0, incorrect: 0, empty: 0 };
  answers?.forEach((answer, index) => counts[studyAnswerStatus(answer, slots[index].acceptedAnswers)]++);
  useEffect(() => {
    if (answers) retry.current?.focus();
    else form.current?.querySelector<HTMLInputElement>("[data-study-input]")?.focus();
  }, [answers, generation]);
  let position = 0;
  return <form ref={form} data-study-area onSubmit={event => {
    event.preventDefault();
    dirty.current = true; onDirty?.(true);
    setAnswers(Array.from(form.current?.querySelectorAll<HTMLInputElement>("[data-study-input]") ?? [], input => input.value));
  }} onChange={event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.value.trim()) filledInputs.current.add(input.id); else filledInputs.current.delete(input.id);
    const hasAnswers = filledInputs.current.size > 0;
    if (dirty.current !== hasAnswers) { dirty.current = hasAnswers; onDirty?.(hasAnswers); }
  }}>
    {groups.map(group => <section key={group.verb} aria-label={group.verb} className="min-w-0 border-t border-stone-300 py-4">
      <h2 className="text-xl font-bold text-primary-ink">{group.verb.toLocaleUpperCase("it-IT")}</h2>
      {group.tables.map(table => {
        const title = `${table.tense}${table.polarity ? ` — ${table.polarity === "affirmative" ? t.affirmative : t.negative}` : ""}`;
        return <section key={`${table.tense}-${table.polarity ?? ""}`} aria-label={title} className="min-w-0 py-3">
          <h3 className="font-semibold text-primary-ink">{title}</h3>
          {table.tense === "participio passato" && <p className="mt-1 text-sm text-stone-600">{t.participle}</p>}
          {group.verb === "applaudire" && ["presente", "congiuntivo presente"].includes(table.tense) && <p className="text-sm">{t.applaudire}</p>}
          {group.verb === "volere" && table.tense === "imperativo" && <p className="text-sm">{t.volere}</p>}
          <dl className="mt-2 space-y-1">{table.slots.map((slot, slotIndex) => {
            const index = position++;
            const value = answers?.[index] ?? "";
            const status = studyAnswerStatus(value, slot.acceptedAnswers);
            const person = slot.person ?? t.single;
            const inputId = `${id}-${index}`;
            return <div key={`${slot.person ?? "single"}-${slotIndex}`} className="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-x-3 py-1">
              <dt className="whitespace-nowrap text-stone-700">{answers ? person : <label htmlFor={inputId}>{person}</label>}</dt>
              <dd className="min-w-0">{!answers ? <input key={generation} id={inputId} aria-label={`${group.verb} · ${title} · ${person}`} data-study-input type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={10000}
                className="min-h-11 w-full min-w-0 rounded-md border border-stone-500 bg-white px-2 py-2 text-base"
                onKeyDown={event => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  const inputs = Array.from(form.current?.querySelectorAll<HTMLInputElement>("[data-study-input]") ?? []);
                  (inputs[inputs.indexOf(event.currentTarget) + 1] ?? verify.current)?.focus();
                }} /> : <span className="block leading-6 [overflow-wrap:anywhere]">
                  {status !== "empty" && <><StudyResultIcon status={status} /><span className="sr-only">{status === "correct" ? t.correct : t.incorrect}: </span></>}
                  <span className={status === "correct" ? "text-green-800" : "text-black"}><ExpectedForms verb={group.verb} table={table} slot={slot} /></span>
                  {status === "incorrect" && <> <span className="text-red-800">({value.trim()})</span></>}
                </span>}</dd>
            </div>;
          })}</dl>
        </section>;
      })}
    </section>)}
    <div role="status" aria-atomic="true" className="my-3 flex flex-wrap items-center gap-x-4 gap-y-2">{answers && <>
      <span><StudyResultIcon status="correct" /><span className="sr-only">Corrette: </span>{counts.correct}</span>
      <span><StudyResultIcon status="incorrect" /><span className="sr-only">Errate: </span>{counts.incorrect}</span>
      <span><StudyResultIcon status="empty" /><span className="sr-only">Vuote: </span>{counts.empty}</span>
      <span>Totale: {slots.length}</span>
    </>}</div>
    {!answers ? <button ref={verify} type="submit" className="action-primary">{t.verify}</button> : <button ref={retry} type="button" className="action-secondary" onClick={event => {
      event.preventDefault(); filledInputs.current.clear(); dirty.current = false; onDirty?.(false); setAnswers(null); setGeneration(value => value + 1);
    }}>{t.retry}</button>}
  </form>;
});

export function ConjugationStudy() {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const cancelConfirmation = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const applying = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [requestStudy] = useState(createStudyRequestQueue);
  // Cache only completed reads: pending/aborted work belongs to its generation.
  const availability = useRef(new Map<string, StudyData>());
  const content = useRef(new Map<string, StudyData>());
  const [inventory, setInventory] = useState<{ generation: number; verbs: string[]; failed?: boolean }>();
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [draft, setDraft] = useState<Selection>({ verbs: [], tenses: [] });
  const [active, setActive] = useState<{ selection: Selection; groups: StudyGroup[] } | null>(null);
  const [preview, setPreview] = useState<{ key: string; groups: StudyGroup[]; tenses: Record<string, string[]> } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [reload, setReload] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const currentInventory = inventory?.generation === reload ? inventory : undefined;
  const verbs = currentInventory?.verbs;
  const loading = !currentInventory || previewLoading;
  const error = currentInventory?.failed ? t.unavailable : previewError;

  useEffect(() => {
    if (confirming) { confirmation.current?.showModal(); cancelConfirmation.current?.focus(); }
  }, [confirming]);

  useEffect(() => {
    const controller = new AbortController();
    availability.current.clear(); content.current.clear();
    async function loadInventory() {
      try {
        const data = await fetchStudy("", [], controller.signal);
        const values = [...data.verbs]; let cursor = data.nextCursor;
        while (cursor) {
          const response = await fetch(`/api/studio/coniugazioni/verbi?${new URLSearchParams({ cursor })}`, { cache: "no-store", signal: controller.signal });
          if (!response.ok) throw new Error();
          const page = await response.json(); values.push(...page.values); cursor = page.nextCursor;
        }
        if (!controller.signal.aborted) setInventory({ generation: reload, verbs: ordered(values) });
      } catch {
        if (!controller.signal.aborted) setInventory({ generation: reload, verbs: [], failed: true });
      }
    }
    void loadInventory();
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal(); search.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const resize = () => {
      dialog.current?.style.setProperty("--study-height", `${viewport?.height ?? window.innerHeight}px`);
      dialog.current?.style.setProperty("--study-top", `${viewport?.offsetTop ?? 0}px`);
    };
    resize(); viewport?.addEventListener("resize", resize); viewport?.addEventListener("scroll", resize);
    return () => { document.body.style.overflow = previous; viewport?.removeEventListener("resize", resize); viewport?.removeEventListener("scroll", resize); };
  }, [open]);

  useEffect(() => {
    if (!verbs?.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    let current = true;
    async function read(verb: string, tenses: string[], cache: Map<string, StudyData>, key: string) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const cached = cache.get(key);
      if (cached) return cached;
      const data = await requestStudy(verb, tenses, signal);
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      cache.set(key, data);
      return data;
    }
    async function loadPreview() {
      setPreviewLoading(true); setPreviewError("");
      try {
        const data = await Promise.all(ordered(draft.verbs).map(async verb => {
          const available = await read(verb, [], availability.current, verb);
          const tenses = ordered(draft.tenses).filter(tense => available.tenses.includes(tense));
          const key = JSON.stringify([verb, tenses]);
          return { verb, tenses: available.tenses, tables: tenses.length ? (await read(verb, tenses, content.current, key)).tables : [] };
        }));
        if (current) setPreview({ key: selectionKey(draft), groups: data.map(({ verb, tables }) => ({ verb, tables })), tenses: Object.fromEntries(data.map(item => [item.verb, item.tenses])) });
      } catch {
        if (current) { controller.abort(); availability.current.clear(); content.current.clear(); setPreviewError(t.unavailable); }
      } finally { if (current) setPreviewLoading(false); }
    }
    void loadPreview();
    return () => { current = false; controller.abort(); };
  }, [draft, verbs, reload, requestStudy]);

  function close() { dialog.current?.close(); setOpen(false); trigger.current?.focus(); }
  const matches = useMemo(() => (verbs ?? []).filter(verb => (!selectedOnly || draft.verbs.includes(verb)) && verb.toLocaleLowerCase("it-IT").includes(query.trim().toLocaleLowerCase("it-IT"))), [verbs, draft.verbs, query, selectedOnly]);
  const ready = preview?.key === selectionKey(draft) && !loading && !error;
  const groups = ready ? preview.groups : [];
  const total = countForms(groups);
  const tenses = ordered([...Object.values(preview?.tenses ?? {}).flat(), ...draft.tenses]);
  const changed = !active || selectionKey(active.selection) !== selectionKey(draft);
  const warn = Boolean(active && dirty && changed);
  const toggle = (key: keyof Selection, value: string) => { if (key === "verbs" && selectedOnly && draft.verbs.includes(value)) search.current?.focus(); setDraft(current => ({ ...current, [key]: current[key].includes(value) ? current[key].filter(item => item !== value) : [...current[key], value] })); };
  function applySelection() {
    if (applying.current || !ready || !total) return;
    applying.current = true;
    if (changed) { setActive({ selection: { verbs: ordered(draft.verbs), tenses: ordered(draft.tenses) }, groups: groups.filter(group => group.tables.length) }); setDirty(false); }
    confirmation.current?.close(); setConfirming(false); close();
  }
  function dismissConfirmation() {
    confirmation.current?.close(); setConfirming(false); applyButton.current?.focus();
  }
  return <div className="min-w-0 space-y-4">
    <div><h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1><p className="mt-2">{t.intro}</p><p className="mt-2 text-sm text-stone-700">{t.scope}</p></div>
    {active && <div className="min-w-0 rounded-lg border border-stone-200 p-3">
      <p className="font-semibold">{t.summary(active.selection.verbs.length, active.selection.tenses.length, countForms(active.groups))}</p>
      <p className="mt-1 break-words text-sm">{ordered(active.selection.verbs).join(", ")} · {ordered(active.selection.tenses).join(", ")}</p>
    </div>}
    <button ref={trigger} type="button" className="action-secondary" aria-haspopup="dialog" aria-expanded={open} onClick={() => {
      setDraft(active?.selection ?? draft); setQuery(""); setSelectedOnly(false); applying.current = false; setOpen(true);
    }}>{active ? "Modifica selezione" : "Scegli verbi e tempi"}</button>
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`}
      className="fixed inset-x-0 top-[var(--study-top,0px)] m-auto my-2 h-[calc(var(--study-height,100dvh)-1rem)] max-h-[calc(var(--study-height,100dvh)-1rem)] w-[calc(100%-1rem)] max-w-3xl overflow-hidden rounded-xl border border-stone-300 bg-white text-stone-900 shadow-xl backdrop:bg-black/60 sm:my-auto sm:h-fit sm:max-h-[min(50rem,calc(var(--study-height,100dvh)-2rem))]"
      onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
        if (event.key !== "Tab") return;
        const controls = dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
        const first = controls?.[0], last = controls?.[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className="flex h-full max-h-[inherit] min-h-0 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-stone-200 p-4"><h2 id={`${id}-title`} className="text-xl font-semibold text-primary-ink">Scegli verbi e tempi</h2><button type="button" className="action-secondary px-3" aria-label="Chiudi selezione" onClick={close}>×</button></div>
        <div className="min-h-0 space-y-6 overflow-y-auto overscroll-contain p-4">
          <p id={`${id}-help`} className="text-sm">Seleziona i verbi e i tempi. Sono incluse solo le combinazioni disponibili negli esercizi pubblicati.</p>
          <fieldset aria-label="Verbi" className="min-w-0"><legend className="mb-3 w-full"><span className="flex items-baseline justify-between gap-3"><span className="font-semibold">Verbi</span><span aria-live="polite" className="shrink-0 text-sm text-stone-600">{selectedCount(draft.verbs.length)}</span></span></legend>
            <label htmlFor={`${id}-search`} className="block">{t.search}</label><input ref={search} id={`${id}-search`} type="search" value={query} onChange={event => setQuery(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-stone-500 px-3 text-base" />
            <div className="my-4 space-y-3">
              <div role="group" aria-label="Azioni sui risultati" className="grid grid-cols-2 gap-2">
                <button type="button" className="action-secondary px-2 text-sm" onClick={() => setDraft(current => ({ ...current, verbs: ordered([...current.verbs, ...matches]) }))}>Seleziona i risultati</button>
                <button type="button" className="action-secondary px-2 text-sm" onClick={() => setDraft(current => ({ ...current, verbs: current.verbs.filter(verb => !matches.includes(verb)) }))}>Deseleziona i risultati</button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                <button type="button" className="action-secondary px-2 text-sm" onClick={() => setDraft(current => ({ ...current, verbs: [] }))}>Deseleziona tutti</button>
                <button type="button" className={`action-secondary px-2 text-sm ${selectedOnly ? "border-primary-ink bg-primary-soft font-semibold ring-2 ring-primary-ink" : ""}`} aria-pressed={selectedOnly} onClick={() => setSelectedOnly(value => !value)}><span aria-hidden="true">{selectedOnly ? "✓ " : ""}</span>Solo selezionati</button>
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-stone-300 p-2" role="group" aria-label="Verbi disponibili">
              {matches.map(verb => <label key={verb} className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-2 hover:bg-primary-soft focus-within:bg-primary-soft"><input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.verbs.includes(verb)} onChange={() => toggle("verbs", verb)} /><span className="min-w-0 break-words">{verb}</span></label>)}
              {!matches.length && <p role="status" className="p-2 text-sm text-stone-700">{selectedOnly ? "Nessun verbo selezionato corrisponde alla ricerca." : t.noVerbs}</p>}
            </div>
            <div className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto p-1" aria-label="Verbi selezionati">{ordered(draft.verbs).map(verb => <button key={verb} type="button" className="action-secondary px-3 py-2 text-sm" aria-label={`Rimuovi ${verb}`} onClick={() => { toggle("verbs", verb); search.current?.focus(); }}>{verb} ×</button>)}</div>
          </fieldset>
          <fieldset aria-label={t.tenses} className="min-w-0 border-t border-stone-200 pt-4"><legend className="w-full"><span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{t.tenses}</span><span aria-live="polite" className="shrink-0 text-sm text-stone-600">{selectedCount(draft.tenses.length)}</span></span></legend>
            <div className="mb-4 grid grid-cols-2 gap-2"><button type="button" className="action-secondary px-2 text-sm" onClick={() => { setDraft(current => ({ ...current, tenses })); }}>Seleziona tutti</button><button type="button" className="action-secondary px-2 text-sm" onClick={() => { setDraft(current => ({ ...current, tenses: [] })); }}>Deseleziona tutti</button></div>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-stone-300 p-2">{tenses.map(tense => <label key={tense} className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 py-2 hover:bg-primary-soft focus-within:bg-primary-soft"><input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.tenses.includes(tense)} onChange={() => toggle("tenses", tense)} />{tense}</label>)}</div>
          </fieldset>
          {ready && draft.verbs.map(verb => {
            const missing = draft.tenses.filter(tense => !preview.tenses[verb]?.includes(tense));
            return missing.length > 0 && <p key={verb} className="text-sm text-stone-700">{verb}: non disponibili — {missing.join(", ")}.</p>;
          })}
          {loading && <p role="status"><Spinner />{t.loading}</p>}
          {error && <div role="alert"><p>{error}</p><button type="button" className="action-secondary" onClick={() => {
            setPreviewError(""); setPreviewLoading(false); setReload(value => value + 1);
          }}>{t.retry}</button></div>}
          {draft.verbs.length > 0 && draft.tenses.length > 0 && ready && !total && <p role="status">Nessuna combinazione disponibile. Modifica la selezione.</p>}
          {ready && <p role="status" className="font-semibold">{t.summary(draft.verbs.length, draft.tenses.length, total)}</p>}
          {total >= 300 && <p className="rounded border border-amber-500 p-3">La selezione contiene {total} campi: lo studio potrebbe richiedere molto tempo. Tutte le forme saranno incluse.</p>}
        </div>
        <div className="shrink-0 border-t border-stone-300 bg-stone-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {(!draft.verbs.length || !draft.tenses.length) && <p role="status" id={`${id}-incomplete`} className="mb-3 text-sm text-stone-700">Seleziona almeno un verbo e un tempo.</p>}
          <div className="flex gap-3"><button type="button" className="action-secondary grow" onClick={close}>Annulla</button><button ref={applyButton} type="button" className="action-primary grow" disabled={!ready || !total} aria-describedby={!draft.verbs.length || !draft.tenses.length ? `${id}-incomplete` : undefined} onClick={() => {
            if (warn) setConfirming(true); else applySelection();
          }}>Inizia lo studio</button></div>
        </div>
      </div>
    </dialog>
    <dialog ref={confirmation} aria-labelledby={`${id}-confirm-title`} aria-describedby={`${id}-confirm-help`}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-stone-300 bg-white p-5 text-stone-900 shadow-xl backdrop:bg-black/60"
      onCancel={event => { event.preventDefault(); dismissConfirmation(); }} onKeyDown={event => {
        if (event.key !== "Tab") return;
        const buttons = confirmation.current?.querySelectorAll("button");
        if (event.shiftKey && document.activeElement === buttons?.[0]) { event.preventDefault(); buttons?.[1]?.focus(); }
        else if (!event.shiftKey && document.activeElement === buttons?.[1]) { event.preventDefault(); buttons?.[0]?.focus(); }
      }}>
      <h2 id={`${id}-confirm-title`} className="text-xl font-semibold text-primary-ink">Cambiare la selezione?</h2>
      <p id={`${id}-confirm-help`} className="mt-3">Modificando i verbi o i tempi, perderai le risposte e i risultati della sessione corrente.</p>
      <div className="mt-5 flex flex-wrap gap-3"><button ref={cancelConfirmation} type="button" className="action-secondary grow" onClick={dismissConfirmation}>Annulla</button><button type="button" className="action-primary grow" onClick={applySelection}>Cambia selezione</button></div>
    </dialog>
    {active && <StudySession key={selectionKey(active.selection)} groups={active.groups} onDirty={setDirty} />}
  </div>;
}
