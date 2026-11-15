import type { AttemptResult } from "@/lib/attempts/result";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Counts and percentage are the existing trusted result, never recalculated grades. */
export function ResultOverview({ result }: { result: Pick<AttemptResult, "percentage" | "correct" | "total" | "attempted"> }) {
  const percentage = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 }).format(result.percentage);
  return <div className="mt-4 min-w-0" role="status">
    <p className="text-4xl font-bold tracking-tight text-stone-950">{percentage}%</p>
    <p className="mt-1 text-lg font-semibold">{result.correct} / {result.total} corrette</p>
    <progress className="mt-3 block h-2 w-full" value={result.percentage} max={100} aria-label={t.correctPercentage} />
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
      <span className="text-emerald-800">{t.resultCounts.correct(result.correct)}</span>
      <span className="text-red-800">{t.resultCounts.incorrect(result.attempted - result.correct)}</span>
      <span className="text-stone-600">{t.resultCounts.unanswered(result.total - result.attempted)}</span>
    </div>
    <p className="sr-only">{t.attemptedCount(result.attempted, result.total)}</p>
  </div>;
}
