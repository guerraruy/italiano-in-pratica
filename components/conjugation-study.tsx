"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MultiSelectFilter } from "@/components/multi-select-filter";
import { compactStudyForms, studyAnswerStatus, type StudyData, type StudySlot, type StudyTable } from "@/lib/study/conjugations";
import { studyIt as t } from "@/lib/strings/study-it";

async function fetchStudy(verb: string, tenses: string[], signal: AbortSignal): Promise<StudyData> {
  const params = new URLSearchParams();
  if (verb) params.set("verb", verb);
  for (const tense of tenses) params.append("tense", tense);
  const response = await fetch(`/api/studio/coniugazioni?${params}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(t.unavailable);
  return response.json();
}

function ExpectedForms({ verb, table, slot }: { verb: string; table: StudyTable; slot: StudySlot }) {
  const forms = compactStudyForms(verb, table.tense, slot);
  return <>{forms.primary.join(" · ")}{forms.rare.map((form, index) => <span key={form}>
    {forms.primary.length || index ? " · " : ""}{form} <span className="text-sm">({t.rare})</span>
  </span>)}</>;
}

export function StudyExercise({ verb, table }: { verb: string; table: StudyTable }) {
  const id = useId();
  const firstInput = useRef<HTMLInputElement>(null);
  const verifyButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const focusAfterReset = useRef(false);
  const [values, setValues] = useState<string[]>(table.slots.map(() => ""));
  const [checked, setChecked] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const title = `${table.tense}${table.polarity ? ` — ${table.polarity === "affirmative" ? t.affirmative : t.negative}` : ""}`;
  useEffect(() => {
    if (checked) retryButton.current?.focus();
    else if (focusAfterReset.current) { firstInput.current?.focus(); focusAfterReset.current = false; }
  }, [checked]);
  return <section aria-labelledby={`${id}-title`} className="min-w-0 border-b border-stone-200 py-5">
    <h2 id={`${id}-title`} className="text-lg font-semibold text-primary-ink">{title}</h2>
    {table.tense === "participio passato" && <p className="mt-1 text-sm text-stone-600">{t.participle}</p>}
    {verb === "applaudire" && ["presente", "congiuntivo presente"].includes(table.tense) && <p className="mt-1 text-sm text-stone-700">{t.applaudire}</p>}
    {verb === "volere" && table.tense === "imperativo" && <p className="mt-1 text-sm text-stone-700">{t.volere}</p>}
    <form className="mt-2" onSubmit={event => {
      event.preventDefault(); setChecked(true); setAnnouncement(t.revealed);
    }}>
      <dl className="space-y-1">
        {table.slots.map((slot, index) => {
          const status = checked ? studyAnswerStatus(values[index], slot.acceptedAnswers) : "empty";
          const person = slot.person ?? t.single;
          return <div key={slot.person ?? "single"} className="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-x-3 py-1">
            <dt className="whitespace-nowrap text-stone-700">{checked ? person : <label htmlFor={`${id}-${index}`}>{person}</label>}</dt>
            <dd className="min-w-0">
              {!checked ? <input ref={index === 0 ? firstInput : undefined} id={`${id}-${index}`} data-study-input value={values[index]} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false}
                maxLength={10000} className="min-h-11 w-full min-w-0 rounded-md border border-stone-400 bg-white px-2 py-2 text-base"
                onKeyDown={event => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  const root = event.currentTarget.closest("[data-study-area]") ?? event.currentTarget.form;
                  const inputs = Array.from(root?.querySelectorAll<HTMLInputElement>("input[data-study-input]") ?? []);
                  const next = inputs[inputs.indexOf(event.currentTarget) + 1];
                  (next ?? verifyButton.current)?.focus();
                }}
                onChange={event => setValues(current => current.map((value, position) => position === index ? event.target.value : value))} /> :
                <span className="block leading-6 [overflow-wrap:anywhere]">
                  {status !== "empty" && <span className="sr-only">{status === "correct" ? t.correct : t.incorrect}: </span>}
                  <span className={status === "correct" ? "text-green-800" : "text-black"}><ExpectedForms verb={verb} table={table} slot={slot} /></span>
                  {status === "incorrect" && <> <span className="text-red-800">({values[index].trim()})</span></>}
                </span>}
            </dd>
          </div>;
        })}
      </dl>
      <p role="status" aria-atomic="true" className="sr-only">{announcement}</p>
      <div className="mt-3">
        {!checked ? <button ref={verifyButton} type="submit" className="action-primary">{t.verify}</button> :
          <button ref={retryButton} type="button" className="action-secondary" onClick={event => {
            // The same DOM button becomes submit after reset; cancel this click's native action.
            event.preventDefault();
            focusAfterReset.current = true; setValues(table.slots.map(() => "")); setChecked(false); setAnnouncement(t.cleared);
          }}>{t.retry}</button>}
      </div>
    </form>
  </section>;
}

export function ConjugationStudy() {
  const id = useId();
  const request = useRef<AbortController | null>(null);
  const inventoryGeneration=useRef(0);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [paged,setPaged]=useState(false);
  const [verbs, setVerbs] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [verb, setVerb] = useState("");
  const [available, setAvailable] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [tables, setTables] = useState<StudyTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const controller = new AbortController(); request.current = controller;
    fetchStudy("", [], controller.signal).then(data => { if (!controller.signal.aborted) { setVerbs(data.verbs); setNextCursor(data.nextCursor??null);setPaged(data.nextCursor!==undefined); setLoading(false); } })
      .catch(() => { if (!controller.signal.aborted) { setError(t.unavailable); setLoading(false); } });
    return () => { request.current?.abort(); };
  }, []);

  async function load(nextVerb: string, tenses: string[]) {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setError(""); setLoading(true); setTables([]);
    try {
      const data = await fetchStudy(nextVerb, tenses, controller.signal);
      if (controller.signal.aborted) return;
      if(data.verbs.length)setVerbs(data.verbs);
      if (!tenses.length) { setAvailable(data.tenses); setSelected([]); }
      setTables(data.tables); setGeneration(current => current + 1);
    } catch { if (!controller.signal.aborted) setError(t.unavailable); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }
  useEffect(()=>{if(!paged)return;const controller=new AbortController();inventoryGeneration.current++;
    fetch(`/api/studio/coniugazioni/verbi?${new URLSearchParams({prefix:query.trim()})}`,{signal:controller.signal,cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{if(!controller.signal.aborted){setVerbs(data.values);setNextCursor(data.nextCursor);}}).catch(()=>{if(!controller.signal.aborted)setError(t.unavailable);});return()=>controller.abort();
  },[query,paged]);
  const matches = verbs.filter(value => value.toLocaleLowerCase("it-IT").includes(query.trim().toLocaleLowerCase("it-IT")));
  return <div data-study-area className="min-w-0 space-y-3">
    <div><h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1><p className="mt-2">{t.intro}</p><p className="mt-2 text-sm text-stone-700">{t.scope}</p></div>
    <div className="min-w-0 space-y-3 rounded-lg border border-stone-200 bg-white p-3 sm:p-4">
      <div><label htmlFor={`${id}-search`} className="mb-2 block font-semibold">{t.search}</label>
        <input id={`${id}-search`} type="search" value={query} onChange={event => {inventoryGeneration.current++;setNextCursor(null);setQuery(event.target.value);}} className="min-h-11 w-full rounded-lg border border-stone-500 px-3 text-base" autoComplete="off" />
      </div>
      <div><label htmlFor={`${id}-verb`} className="mb-2 block font-semibold">{t.verb}</label>
        <select id={`${id}-verb`} value={verb} className="min-h-11 w-full rounded-lg border border-stone-500 bg-white px-3 text-base" onChange={event => {
          const next = event.target.value; setVerb(next); setAvailable([]); setSelected([]); void load(next, []);
        }}>
          <option value="">{t.choose}</option>
          {verb && !matches.includes(verb) && <option value={verb}>{verb}</option>}
          {matches.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        {nextCursor&&<button type="button" className="action-secondary mt-2" disabled={loading} onClick={async()=>{const generation=inventoryGeneration.current;setLoading(true);try{const response=await fetch(`/api/studio/coniugazioni/verbi?${new URLSearchParams({prefix:query.trim(),cursor:nextCursor})}`,{cache:'no-store'});if(!response.ok)throw Error();const data=await response.json();if(generation!==inventoryGeneration.current)return;setVerbs(current=>[...new Set([...current,...data.values] as string[])]);setNextCursor(data.nextCursor);}catch{if(generation===inventoryGeneration.current)setError(t.unavailable);}finally{if(generation===inventoryGeneration.current)setLoading(false);}}}>Altri verbi</button>}
        {!matches.length && !loading && <p role="status" className="mt-2">{t.noVerbs}</p>}
      </div>
      {verb && available.length > 0 && <>
        <MultiSelectFilter control={{ key: "tense", label: t.tenses, options: available.map(value => ({ value, label: value })) }} values={selected} onChange={values => { setSelected(values); setTables([]); }} compact />
        {!selected.length && <p>{t.chooseTense}</p>}
        <button type="button" className="action-primary w-full sm:w-auto" disabled={loading || !selected.length} onClick={() => void load(verb, selected)}>{t.load}</button>
      </>}
      {loading && <p role="status">{t.loading}</p>}
      {error && <div><p role="alert">{error}</p><button type="button" className="action-secondary mt-2" onClick={() => void load(verb, selected)}>{t.retry}</button></div>}
    </div>
    {tables.map(table => <StudyExercise key={`${generation}-${verb}-${table.tense}-${table.polarity ?? ""}`} verb={verb} table={table} />)}
  </div>;
}
