'use client';

import { Spinner } from "@/components/loading-indicator";
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ATTEMPT_SIZES, type AttemptSize } from '@/lib/quiz/attempt-size';
import { LARGE_ATTEMPT_THRESHOLD } from '@/lib/quiz/independent-size';
import { practiceIt as t } from '@/lib/strings/practice-it';
import type { Preparation } from '@/lib/question-storage/retrieval';

type Topic = { value: string; label: string };
type TopicPage = { values: string[]; labels: string[]; nextCursor: string | null; publicationToken: string };

function TopicPicker({ editionId, selected, onChange, revision }: {
  editionId: string; selected: string[]; onChange: (selection: string[]) => void; revision: string;
}) {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [request, setRequest] = useState({ prefix: '', cursor: '' });

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      editionId, dimension: 'subtopic', prefix: request.prefix, expectedRevision: revision,
    });
    if (request.cursor) params.set('cursor', request.cursor);

    async function read() {
      try {
        const response = await fetch('/api/practice/inventory?' + params, { cache: 'no-store', signal: controller.signal });
        if (response.status === 409) {
          if (!controller.signal.aborted) setError(t.subtopics.publicationChanged);
          return;
        }
        if (!response.ok) throw Error();
        const page: TopicPage = await response.json();
        if (controller.signal.aborted) return;
        if (page.publicationToken !== revision || page.labels?.length !== page.values.length) throw Error();
        const items = page.values.map((value, i) => ({ value, label: page.labels[i] }));
        setTopics(previous => (request.cursor ? [...previous, ...items] : items)
          .sort((a, b) => a.label.localeCompare(b.label, 'it-IT') || a.value.localeCompare(b.value, 'it-IT')));
        setNext(page.nextCursor);
      } catch {
        if (!controller.signal.aborted) setError(t.subtopics.loadError);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }

    const timer = setTimeout(read, request.prefix && !request.cursor ? 180 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [editionId, request, revision]);

  function load(prefix: string, cursor = '') {
    if (!cursor) {
      setTopics([]);
      setNext(null);
    }
    setBusy(true);
    setError('');
    setRequest({ prefix, cursor });
  }

  return <div className="mt-4">
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <span className="text-sm font-medium text-stone-700" role="status">{selected.length
        ? t.subtopics.selectionCount(selected.length) : t.subtopics.empty}</span>
      {selected.length > 0 && <button type="button" className="min-h-11 font-medium text-primary-ink underline underline-offset-4"
        onClick={() => onChange([])}>{t.deselectAll}</button>}
    </div>
    <details className="my-2" onToggle={event => {
      if (!event.currentTarget.open && request.prefix) load('');
    }}>
      <summary className="min-h-11 w-fit cursor-pointer py-3 text-sm font-semibold text-primary-ink">
        {t.subtopics.searchLabel}
      </summary>
      <input type="search" aria-label={t.subtopics.searchLabel} placeholder={t.subtopics.searchPlaceholder} maxLength={120}
        value={request.prefix} onChange={event => load(event.target.value)}
        className="mb-2 min-h-11 w-full rounded-lg border border-stone-500 px-3 text-base" />
    </details>
    <div className="max-h-96 overflow-y-auto p-1" role="group" aria-label={t.subtopics.list} aria-busy={busy}>
      <div className="grid gap-2 md:grid-cols-2">
        {topics.map(({ value, label }) => <label key={value}
          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-stone-500 px-3 py-2 hover:border-primary has-checked:border-primary has-checked:bg-primary-soft">
          <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={selected.includes(value)}
            onChange={event => onChange(event.target.checked ? [...selected, value] : selected.filter(item => item !== value))} />
          <span className="min-w-0 wrap-anywhere">{label}</span>
        </label>)}
      </div>
    </div>
    {busy && <p role="status" className="py-2"><Spinner />{t.subtopicSetup.loading}</p>}
    {error && <div className="mt-2">
      <p role="alert">{error}</p>
      {error !== t.subtopics.publicationChanged && <button type="button" className="action-secondary mt-2"
        onClick={() => load(request.prefix, request.cursor)}>{t.subtopicSetup.retry}</button>}
    </div>}
    {!error && next && <button type="button" className="action-secondary mt-3" disabled={busy}
      onClick={() => load(request.prefix, next)}>{t.subtopics.loadMore}</button>}
    {!error && !busy && !topics.length && <p role="status">{t.subtopics.noResults}</p>}
  </div>;
}

const choice = 'flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-stone-500 p-3 font-medium hover:border-primary has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary';

export function SubtopicSetup({ editionId, revision, selected, onChange, size, onSize, prepared, busy, started, error, onRetry, children }: {
  editionId: string; revision?: string; selected?: string[]; onChange: (selection?: string[]) => void;
  size: AttemptSize; onSize: (size: AttemptSize) => void; prepared: Preparation | null;
  busy: boolean; started: boolean; error: string; onRetry: () => void; children: ReactNode;
}) {
  const id = useId();
  return <div className={started ? undefined : "mt-6 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-7"}>
    {!started && <>
      {revision && <fieldset disabled={busy} className="min-w-0">
        <legend className="text-lg font-semibold">{t.subtopics.scope}</legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className={choice}>
            <input type="radio" name={id + '-scope'} className="accent-primary" checked={!selected} onChange={() => onChange()} />
            {t.subtopics.all}
          </label>
          <label className={choice}>
            <input type="radio" name={id + '-scope'} className="accent-primary" checked={!!selected} onChange={() => onChange([])} />
            {t.subtopics.manual}
          </label>
        </div>
        {selected && <TopicPicker editionId={editionId} revision={revision} selected={selected} onChange={onChange} />}
      </fieldset>}
      <fieldset disabled={busy} className={revision ? "mt-6 min-w-0 border-t border-stone-200 pt-4" : "min-w-0"}>
        <legend className="float-left mb-4 w-full text-xl font-semibold text-slate-900">{t.attemptSize.title}</legend>
        <div className="clear-both grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ATTEMPT_SIZES.map(option => <label key={option} className="relative flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-slate-300 py-4 text-slate-800 hover:border-primary has-checked:border-primary has-checked:bg-primary-soft has-checked:text-primary-ink has-checked:ring-1 has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-primary">
            <input type="radio" name={id + '-size'} className="peer sr-only" checked={size === option} onChange={() => onSize(option)}
              aria-label={option === 'all' ? t.independentSize.all : t.attemptSize.labels[option]} />
            <svg aria-hidden="true" className="absolute right-2 top-2 hidden text-primary peer-checked:block" width="19" height="19" viewBox="0 0 20 20">
              <circle cx="10" cy="10" r="10" fill="currentColor" />
              <path d="m5.5 10 3 3 6-6" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-2xl font-bold">{option === 'all' ? t.subtopicSetup.allQuestions : option}</span>
            <span className="text-base">{t.subtopicSetup.durations[option]}</span>
          </label>)}
        </div>
      </fieldset>
    </>}
    <div className={started ? undefined : "mt-6 flex flex-col gap-4 border-t border-stone-200 pt-5 sm:flex-row sm:items-center sm:justify-between"}>
      {!started && <div className="min-w-0">
        <div role="status" aria-atomic="true">
          {prepared && <>
            <p className="text-lg font-semibold">{size === 'all' && prepared.selectedCount === prepared.eligibleCount
              ? t.independentSize.complete(prepared.selectedCount)
              : t.subtopicSetup.count(prepared.selectedCount, prepared.eligibleCount)}</p>
            {size !== 'all' && prepared.selectedCount < size && <p className="mt-1 text-sm text-stone-600">{t.subtopicSetup.small}</p>}
            {prepared.selectedCount > LARGE_ATTEMPT_THRESHOLD && <p className="mt-1 text-sm text-amber-900">{t.subtopicSetup.large}</p>}
          </>}
          {!prepared && !error && selected?.length !== 0 && <><Spinner />{t.subtopicSetup.preparing}</>}
        </div>
        {error && <div>
          <p role="alert">{error}</p>
          {error !== t.subtopics.publicationChanged && <button type="button" className="action-secondary mt-2"
            onClick={onRetry}>{t.subtopicSetup.retry}</button>}
        </div>}
      </div>}
      {children}
    </div>
  </div>;
}
