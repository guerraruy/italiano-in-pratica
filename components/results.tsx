import Link from "next/link";
import { useEffect, useRef } from "react";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Display only the trusted submission response, matched to original public text. */
export function Results({ attempt, result, busy, savingAgain = false, error, onRetry, onSaveAgain }: {
  attempt: PublicAttempt | null; result: AttemptResult; busy: boolean; savingAgain?: boolean; error: string; onRetry: () => void; onSaveAgain?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const items = attempt?.questions.map((question) => ({ question, item: result.items?.find((item) => item.questionId === question.id) }));
  const available = items && items.length > 0 && items.length === result.total && items.every(({ question, item }) =>
    item && item.type === question.type && item.correctAnswers?.length > 0 &&
    (question.type !== "multiple-choice" || [item.answer, ...item.correctAnswers].every((id) => question.options.some((option) => option.id === id))))
    && Number.isFinite(result.percentage) && Number.isFinite(result.correct) && Number.isFinite(result.attempted);
  return <section className="mt-8 min-w-0 rounded-2xl border border-stone-200 bg-white p-5 [overflow-wrap:anywhere] sm:p-8" aria-labelledby="results-title">
    <h2 id="results-title" ref={heading} tabIndex={-1} className="text-2xl font-semibold text-primary-ink">{t.completed}</h2>
    {available ? <>
      <div role="status" className="mt-4">
        <p className="text-xl font-semibold">{t.score(result.correct, result.total)}</p>
        <p className="mt-2 text-3xl font-semibold">{new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(result.percentage)}%</p>
        <p className="mt-2 text-stone-700">{t.incorrectCount(result.total - result.correct)}</p>
        <p className="mt-2 text-stone-700">{t.attemptedCount(result.attempted, result.total)}</p>
      </div>
      {result.persistence && result.persistence !== "not-saved" && <p role="status" className="mt-4 font-medium">{t.persistence[result.persistence]}</p>}
      {result.persistence !== "saved" && <p className="mt-4 text-stone-600">{t.resultsLimits}</p>}
      {result.persistence === "failed" && onSaveAgain && <button type="button" className="action-secondary mt-4" disabled={busy} onClick={onSaveAgain}>{savingAgain ? t.saving : t.saveAgain}</button>}
    </> : <p role="alert" className="mt-4">{t.missingResults}</p>}
    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
      <button type="button" className="action-primary" disabled={busy || !attempt} onClick={onRetry}>{busy && !savingAgain ? t.starting : t.retry}</button>
      <Link className="action-secondary" href="/catalogo">{t.catalog}</Link>
    </div>
    <span className="sr-only" role="status">{busy ? savingAgain ? t.saving : t.starting : ""}</span>
    {error && <p role="alert" className="mt-4 font-medium text-red-800">{error}</p>}
    {available && <>
      <h3 className="mt-8 text-xl font-semibold">{t.corrections}</h3>
      <ol className="mt-4 grid min-w-0 gap-5">{items.map(({ question, item }, index) => {
        if (!item) return null;
        const display = (answer: string) => question.type === "multiple-choice" ? question.options.find((option) => option.id === answer)!.text : answer;
        return <li key={question.id} className="min-w-0 rounded-xl border border-stone-300 p-4">
          <h4 className="font-semibold">{t.question(index + 1, result.total)}</h4>
          <p className="mt-2 whitespace-pre-wrap">{question.prompt}</p>
          <p className={`mt-3 font-semibold ${item.correct ? "text-emerald-900" : "text-red-800"}`}><span aria-hidden="true">{item.correct ? "✓" : "✗"} </span>{item.correct ? t.correct : t.incorrect}</p>
          <dl className="mt-3 space-y-2">
            <div><dt className="font-semibold">{t.answer}</dt><dd className="whitespace-pre-wrap">{display(item.answer)}</dd></div>
            <div><dt className="font-semibold">{item.correctAnswers.length > 1 ? t.accepted : t.correctAnswer}</dt><dd><ul className="list-inside list-disc">{item.correctAnswers.map((answer, position) => <li className="whitespace-pre-wrap" key={position}>{display(answer)}</li>)}</ul></dd></div>
            {item.explanation && <div><dt className="font-semibold">{t.explanation}</dt><dd className="whitespace-pre-wrap">{item.explanation}</dd></div>}
          </dl>
        </li>;
      })}</ol>
    </>}
  </section>;
}
