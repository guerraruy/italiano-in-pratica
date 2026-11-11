"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { PracticeControl } from "@/lib/attempts/public-attempt";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Applied values belong to Practice; this dialog owns only an unconfirmed draft. */
export function VerbMultiSelector({ control, values, onChange }: {
  control: PracticeControl; values: string[]; onChange: (values: string[]) => void;
}) {
  const copy = control.key === "subtopic" ? t.subtopics : t.verbs;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selectedView = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const options = useMemo(() => [...control.options].sort((a, b) => a.label.localeCompare(b.label, "it")), [control.options]);
  // Reconcile against current props on every render and again on confirmation.
  // New options stay unselected; removed options can never be submitted.
  const available = new Set(options.map(option => option.value));
  const applied = values.filter(value => available.has(value));
  const selected = new Set(draft.filter(value => available.has(value)));
  const needle = query.trim().toLocaleLowerCase("it-IT");
  const results = options.filter(option => (!selectedOnly || selected.has(option.value))
    && option.label.toLocaleLowerCase("it-IT").includes(needle));
  const summary = t.selected(control.key, applied.length, options.length);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const resize = () => {
      dialog.current?.style.setProperty("--verb-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      dialog.current?.style.setProperty("--verb-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    return () => {
      document.body.style.overflow = previous;
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  function close() { dialog.current?.close(); setOpen(false); trigger.current?.focus(); }
  return <div className="min-w-0">
    <p className="font-semibold">{control.label}</p>
    <button ref={trigger} type="button" aria-label={control.label} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={`${id}-dialog`} aria-describedby={`${id}-summary`}
      className="mt-2 flex min-h-16 w-full items-center justify-between gap-3 rounded-lg border border-stone-500 p-3 text-left text-primary-ink"
      onClick={() => {
        setDraft(applied); setQuery(""); setSelectedOnly(false); setOpen(true);
        dialog.current?.showModal(); search.current?.focus();
      }}>
      <span id={`${id}-summary`}>{summary}</span><span aria-hidden="true">⌄</span>
    </button>
    <dialog ref={dialog} id={`${id}-dialog`} aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`}
      className="verb-selector rounded-xl border border-stone-300 bg-white text-stone-900 shadow-xl backdrop:bg-black/60"
      onCancel={(event) => { event.preventDefault(); close(); }} onClose={() => { setOpen(false); trigger.current?.focus(); }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
        if (event.key !== "Tab") return;
        const controls = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
        const first = controls?.[0], last = controls?.[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <div className="verb-selector-content">
      <div className="min-h-0 p-4 pb-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id={`${id}-title`} className="text-xl font-semibold text-primary-ink">{copy.title}</h2>
          <button type="button" className="action-secondary shrink-0 px-3" aria-label={copy.cancel} onClick={close}>×</button>
        </div>
        <label htmlFor={`${id}-search`} className="mt-3 block font-semibold">{copy.searchLabel}</label>
        <div className="mt-1 flex gap-2">
          <input ref={search} id={`${id}-search`} type="search" placeholder={copy.search} value={query}
            className="min-h-11 w-full min-w-0 rounded-lg border border-stone-500 px-3" autoComplete="off"
            onChange={event => setQuery(event.target.value)} />
          <button type="button" className="action-secondary shrink-0 px-3" aria-label={copy.clear} disabled={!query} onClick={() => { setQuery(""); search.current?.focus(); }}>{copy.clearButton}</button>
        </div>
        <p id={`${id}-help`} className="mt-2 text-sm text-stone-600">{copy.bulkHelp}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="action-secondary px-3 py-2" onClick={() => setDraft(options.map(option => option.value))}>{t.selectAll}</button>
          <button type="button" className="action-secondary px-3 py-2" onClick={() => setDraft([])}>{t.deselectAll}</button>
          <button ref={selectedView} type="button" className="action-secondary px-3 py-2 aria-pressed:border-primary aria-pressed:bg-primary-soft" aria-pressed={selectedOnly} onClick={() => setSelectedOnly(!selectedOnly)}>{copy.selectedOnly}</button>
        </div>
        <p role="status" aria-atomic="true" className="mt-2 text-sm font-medium">{t.selected(control.key, selected.size, options.length)} · {copy.results(results.length)}</p>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-2" role="group" aria-label={copy.list}>
        {results.length ? results.map(({ value, label }) => <label key={value} className="mb-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-stone-500 p-3 has-checked:border-primary has-checked:bg-primary-soft">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={selected.has(value)}
            onChange={event => {
              setDraft(event.target.checked ? [...selected, value] : [...selected].filter(item => item !== value));
              // The unchecked row disappears in this view; retain a usable focus target.
              if (selectedOnly && !event.target.checked) selectedView.current?.focus();
            }} />
          <span className="min-w-0 break-words">{label}</span>
        </label>) : <p className="py-4 text-stone-600">{selectedOnly ? copy.noSelectedResults : copy.noResults}</p>}
      </div>
      </div>
      <div className="verb-selector-footer border-t border-stone-200 p-4">
        {selected.size === 0 && <p className="mb-2 text-sm text-red-800">{copy.empty}</p>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className="action-secondary flex-1" onClick={close}>{copy.cancelButton}</button>
          <button type="button" className="action-primary grow" onClick={() => {
            onChange(control.options.filter(option => selected.has(option.value)).map(option => option.value)); close();
          }}>{copy.confirm(selected.size)}</button>
        </div>
      </div>
    </dialog>
  </div>;
}
