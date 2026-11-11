"use client";
import { ATTEMPT_SIZES, availableAttemptSizes, defaultAttemptSize, type AttemptSize } from "@/lib/quiz/attempt-size";
import { independentAttemptCount, LARGE_ATTEMPT_THRESHOLD } from "@/lib/quiz/independent-size";
import { abuseIt } from "@/lib/strings/abuse-it";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AbandonAttempt } from "@/components/abandon-attempt";
import { it } from "@/lib/strings/it";
import { practiceConfiguration, practiceDefaults, type PracticeSelection } from "@/lib/catalog/practice-configuration";
import { Results } from "@/components/results";
import { VerbMultiSelector } from "@/components/verb-multi-selector";
import { MultiSelectFilter } from "@/components/multi-select-filter";
import { QuestionPrompt } from "@/components/question-prompt";
import { QuestionControls } from "@/components/question-controls";
import type { PracticeSubject, PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { practiceIt as t } from "@/lib/strings/practice-it";

export function Practice({ editionId, subject, categoryHref = "/", children }: { editionId: string; subject: PracticeSubject | null; categoryHref?: string; children?: ReactNode }) {
  const [selection, setSelection] = useState<PracticeSelection>(() => practiceDefaults(subject));
  const configuration = practiceConfiguration(subject, selection);
  const independent = subject?.independentSize === true;
  const availableSizes = independent ? [...ATTEMPT_SIZES] : availableAttemptSizes(configuration?.combinationSizes ?? []);
  const [size, setSize] = useState<AttemptSize>(() => defaultAttemptSize(availableSizes));
  const effectiveSize = availableSizes.includes(size) ? size : defaultAttemptSize(availableSizes);
  const actualCount = configuration ? independent ? independentAttemptCount(effectiveSize, configuration.count)
    : subject?.id === "conjugation" && effectiveSize !== "all" ? effectiveSize : configuration.count : 0;
  const [sizeNotice, setSizeNotice] = useState("");
  const [attempt, setAttempt] = useState<PublicAttempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingAgain, setSavingAgain] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  // Corrections stay only in mounted React state after successful grading.
  const [result, setResult] = useState<AttemptResult | null>(null);
  const locked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const answerInput = useRef<HTMLInputElement>(null);
  const unfinished = attempt !== null && result === null;
  const emptySelection = subject?.controls.some((control) => control.multiple && (selection[control.key] as string[]).length === 0);
  const invalidSelection = subject?.id === "conjugation" ? t.incompleteConjugation : independent ? t.independentSize.invalid : t.selection;
  const selectionError = !subject ? t.subjectUnavailable : configuration ? ""
    : emptySelection ? (subject.id === "conjugation" ? t.noConjugation : subject.controls.some(c => c.key === "subtopic") ? t.subtopics.empty : t.noTypes) : invalidSelection;

  function applySelection(next: PracticeSelection) {
    const sizes = availableAttemptSizes(practiceConfiguration(subject, next)?.combinationSizes ?? []);
    if (subject?.id === "conjugation" && !sizes.includes(effectiveSize)) {
      setSize(defaultAttemptSize(sizes)); setSizeNotice(sizes.length ? t.attemptSize.fallback : "");
    } else { setSize(effectiveSize); setSizeNotice(""); }
    setSelection(next); setError("");
  }

  useEffect(() => {
    if (!unfinished) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const onLink = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest?.("a[href]");
      if (anchor && !anchor.getAttribute("href")?.startsWith("#") && !window.confirm(t.leave)) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onLink, true);
    return () => { window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", onLink, true); };
  }, [unfinished]);

  useEffect(() => {
    if (!attempt || result) return;
    const check = () => { if (Date.now() >= attempt.expiresAt * 1000) setExpired(true); };
    check();
    const timer = window.setInterval(check, 1000);
    return () => window.clearInterval(timer);
  }, [attempt, result]);

  useEffect(() => {
    if (!attempt || document.querySelector("dialog[open]")) return;
    if (!review && !result && attempt.questions[index].type === "text-input") answerInput.current?.focus();
    else heading.current?.focus();
  }, [index, review, attempt, result]);

  async function start(retry = false) {
    if (locked.current || (attempt && !retry)) return;
    if (!retry && selectionError) return;
    locked.current = true; setBusy(true); setError("");
    try {
      const response = await fetch("/api/attempts/start", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(retry && attempt ? { editionId: attempt.edition.id, filters: attempt.filters, previousEnvelope: attempt.envelope, ...(attempt.attemptSize !== undefined ? { attemptSize: attempt.attemptSize, expectedCount: attempt.questions.length } : {}) }
          : { editionId, filters: configuration!.filters, ...(subject?.id === "conjugation" || independent ? { attemptSize: effectiveSize, expectedCount: actualCount } : {}) }) });
      if (!response.ok) { setError(response.status === 413 ? t.transportStart : response.status === 429 ? abuseIt.limited : retry ? t.retryError : response.status === 400 ? invalidSelection : t.startError); return; }
      const data: PublicAttempt = await response.json();
      setAnswers({}); setIndex(0); setReview(false); setExpired(false); setResult(null);
      setAttempt(data);
    } catch { setError(retry ? t.retryError : t.startError); }
    finally { locked.current = false; setBusy(false); }
  }

  const answerFor = (id: string) => Object.hasOwn(answers, id) ? answers[id] : "";
  const valid = (question: PublicAttempt["questions"][number]) => {
    const value = answerFor(question.id);
    return question.type === "multiple-choice" ? question.options.some((option) => option.id === value) : value.trim().length > 0 && value.length <= 10000;
  };
  const count = attempt?.questions.filter(valid).length ?? 0;
  async function submit(saveAgain = false) {
    if (saveAgain && attempt && Date.now() >= attempt.expiresAt * 1000) { setError(t.saveExpired); return; }
    if (!attempt || locked.current || (result && !saveAgain) || expired) return;
    if (count !== attempt.questions.length) { setError(t.incomplete); return; }
    if (Date.now() >= attempt.expiresAt * 1000) { setExpired(true); return; }
    locked.current = true; setBusy(true); setError("");
    setSavingAgain(saveAgain);
    try {
      const response = await fetch("/api/attempts/submit", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ envelope: attempt.envelope, answers: attempt.questions.map((question) => ({ questionId: question.id, answer: answers[question.id] })) }) });
      if (!response.ok) {
        const data = await response.json();
        if (response.status === 400 && data.error === "Il tentativo non è valido o è scaduto. Inizia un nuovo test.") {
          setExpired(true);
          if (saveAgain) setError(t.saveExpired);
        }
        else setError(response.status === 413 ? t.transportLimit : response.status === 429 ? abuseIt.limited : response.status === 410 ? t.removed : response.status === 400 ? t.invalidAnswers : t.submitError);
        return;
      }
      setResult((await response.json() ?? {}) as AttemptResult);
    } catch { setError(t.submitError); }
    finally { locked.current = false; setBusy(false); setSavingAgain(false); }
  }

  const navigation = <>
    {unfinished ? <AbandonAttempt href={categoryHref} disabled={busy} onAbandon={() => {
      setAnswers({}); setAttempt(null); setIndex(0); setReview(false); setError(""); setExpired(false);
    }} /> : <Link className="action-secondary mb-8" href={categoryHref}>{it.catalog.backCategory}</Link>}
    {children}
  </>;
  if (result) return <>{navigation}<Results attempt={attempt} result={result} busy={busy} savingAgain={savingAgain} error={error} onRetry={() => void start(true)} onSaveAgain={() => void submit(true)} /></>;
  if (!attempt) return <>{navigation}<section className="mt-5 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6" aria-labelledby="practice-title">
    <h2 id="practice-title" className="text-2xl font-semibold text-primary-ink">{t.configure}</h2>
    <p className="mt-2 text-stone-600">{subject?.id === "conjugation" ? t.instructionsConjugation : t.instructions}</p>
    <form className="mt-5" onSubmit={(event) => { event.preventDefault(); void start(); }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <legend className="sr-only">{t.configure}</legend>
        {subject?.controls.map((control) => <div key={control.key} className={subject.id === "conjugation" ? "min-w-0" : "min-w-0 sm:col-span-2"}>
          {(control.key === "subtopic" || (subject.id === "conjugation" && control.key === "verb")) && control.multiple ? <VerbMultiSelector control={control} values={selection[control.key] as string[]}
            onChange={(values) => { applySelection({ ...selection, [control.key]: values }); }} /> : control.multiple ? <MultiSelectFilter control={control} values={selection[control.key] as string[]}
            compact={subject.id === "conjugation"} onChange={(values) => { applySelection({ ...selection, [control.key]: values }); }} />
            : control.options.length === 1 ? <p><span className="font-semibold">{control.label}: </span>{control.options[0].label}</p> : <><label htmlFor={`filter-${control.key}`} className="block font-semibold">{control.label}</label>
              <select id={`filter-${control.key}`} value={selection[control.key] as string ?? ""} className="mt-2 min-h-12 w-full rounded-lg border border-stone-500 px-3 py-2"
                onChange={(event) => { applySelection({ ...selection, [control.key]: event.target.value }); }}>
                {control.options.map(({ value, label }) => <option key={value} value={value}
                  disabled={!subject.selections.some(({ values }) => subject.controls.every(({ key }) => values[key] === (key === control.key ? value : selection[key])))}>{label}</option>)}
              </select></>}
        </div>)}
      </fieldset>
      {(subject?.id === "conjugation" || independent) && <fieldset disabled={busy} className="mt-5 min-w-0" aria-describedby="attempt-size-help">
        <legend className="font-semibold">{t.attemptSize.title}</legend>
        <p id="attempt-size-help" className="mt-1 text-sm text-stone-600">{independent ? t.independentSize.help : t.attemptSize.help}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {ATTEMPT_SIZES.map(value => <div key={value} className="min-w-0">
            <label className="flex min-h-12 items-center gap-3 rounded-lg border border-stone-500 p-3 has-checked:border-primary has-checked:bg-primary-soft has-disabled:bg-stone-100">
              <input type="radio" name="attempt-size" value={value} checked={effectiveSize === value} disabled={!availableSizes.includes(value)}
                aria-describedby={!availableSizes.includes(value) ? "size-unavailable" : undefined}
                className="h-5 w-5 shrink-0 accent-primary" onChange={() => { setSize(value); setSizeNotice(""); }} />
              <span>{independent && value === "all" ? t.independentSize.all : t.attemptSize.labels[value]}</span>
            </label>
          </div>)}
        </div>
        {availableSizes.length < ATTEMPT_SIZES.length && <p id="size-unavailable" className="mt-2 text-sm text-stone-600">{t.attemptSize.unavailable}</p>}
        {!independent && <p role="status" aria-atomic="true" className="mt-2 text-sm">{sizeNotice}</p>}
      </fieldset>}
      {independent && <div role="status" aria-atomic="true" className="mt-4 space-y-2">
        <p>{t.independentSize.available(configuration?.count ?? 0, Array.isArray(selection.subtopic) ? selection.subtopic.length : undefined)}</p>
        {configuration && <p>{effectiveSize === "all" ? t.independentSize.complete(actualCount) : t.independentSize.random(actualCount)}</p>}
        {configuration && effectiveSize !== "all" && actualCount < effectiveSize && <p>{t.independentSize.small}</p>}
        {actualCount > LARGE_ATTEMPT_THRESHOLD && <p className="font-medium text-amber-900">{t.independentSize.large(actualCount)}</p>}
      </div>}
      {configuration && <p role="status" className="mt-4 font-medium">{subject?.id === "conjugation" ? t.attemptSize.expected(actualCount) : t.expected(actualCount)}</p>}
      {(selectionError || error) && <p id="selection-error" role="alert" className="mt-4 font-medium text-red-800">{selectionError || error}</p>}
      <button className="action-primary mt-5 w-full sm:w-auto" type="submit" disabled={busy || !!selectionError} aria-describedby={selectionError ? "selection-error" : undefined}>{busy ? t.starting : t.start}</button>
      <span className="sr-only" role="status">{busy ? t.starting : ""}</span>
    </form>
  </section></>;

  const question = attempt.questions[index];
  const openReview = () => { setReview(true); setError(""); };
  const advance = () => {
    if (busy || locked.current || document.querySelector("dialog[open]")) return;
    if (index < attempt.questions.length - 1) setIndex(index + 1);
    else openReview();
  };
  return <>{navigation}<section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6" aria-labelledby="practice-title" aria-busy={busy}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="practice-title" ref={heading} tabIndex={-1} className={`${review ? "text-2xl " : ""}font-semibold text-primary-ink`}>
        {review ? t.reviewTitle : t.question(index + 1, attempt.questions.length)}
      </h2>
      <p className="text-sm text-stone-600" role="status">{t.progress(count, attempt.questions.length)}</p>
    </div>
    <progress className="mt-2 block h-2 w-full accent-primary" value={count} max={attempt.questions.length} aria-label="Risposte inserite" />
    {expired && <p role="alert" className="mt-4 font-medium text-red-800">{t.expired}</p>}
    {error && <p role="alert" className="mt-4 font-medium text-red-800">{error}</p>}
    {review ? <>
      <ol className="mt-5 grid gap-4">{attempt.questions.map((item, position) => <li key={item.id} className="rounded-xl border border-stone-300 p-4">
        <p className="font-semibold">{t.question(position + 1, attempt.questions.length)}</p><p className="mt-2 break-words">{item.prompt}</p>
        <p className="mt-2 break-words">{valid(item) ? `${t.answer}: ${item.type === "multiple-choice" ? item.options.find((option) => option.id === answerFor(item.id))?.text : answerFor(item.id)}` : t.unanswered}</p>
        <button type="button" className="action-secondary mt-3" disabled={busy} aria-label={`${t.edit}: domanda ${position + 1}`} onClick={() => { setIndex(position); setReview(false); setError(""); }}>{t.edit}</button>
      </li>)}</ol>
      {count < attempt.questions.length && <p className="mt-5 font-medium">{t.incomplete}</p>}
      <button type="button" className="action-primary mt-5 w-full" disabled={busy || expired || count !== attempt.questions.length} onClick={() => void submit()}>{busy ? t.submitting : t.submit}</button>
    </> : <>
      <QuestionPrompt question={question} />
      <QuestionControls key={question.id} question={question} position={index + 1} promptId="question-prompt" inputRef={answerInput}
        answer={answerFor(question.id)} onChange={(value) => setAnswers({ ...answers, [question.id]: value })} onAdvance={advance} />
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" className="action-secondary flex-1" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t.previous}</button>
        <button type="button" className="action-primary flex-1" onClick={advance}>{index < attempt.questions.length - 1 ? t.next : t.review}</button>
      </div>
      {index < attempt.questions.length - 1 && <button type="button" className="mt-2 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-primary-ink underline underline-offset-4 hover:bg-primary-soft" onClick={openReview}>{t.review}</button>}
    </>}
    <span className="sr-only" role="status">{busy ? t.submitting : ""}</span>
  </section></>;
}
