import type { ConjugationCoverageComparison } from "@/lib/quiz/conjugation-coverage";
import { coverageIt as t } from "@/lib/strings/coverage-it";
export function AdminConjugationCoverage({ coverage }: { coverage: ConjugationCoverageComparison }) {
  return <section aria-label={t.title} className="space-y-4">
    <h3 className="text-xl font-bold">{t.title}</h3>
    <p>{coverage.complete ? t.complete : t.incomplete}</p>
    <p>{t.completeCount}: {coverage.completeCombinations} · {t.incompleteCount}: {coverage.incompleteCombinations}</p>
    <p>{t.countHint}</p>
    <ul className="grid gap-3 lg:grid-cols-2">{coverage.combinations.map(c => <li key={JSON.stringify([c.verb,c.tense,c.polarity])} className="min-w-0 space-y-3 rounded border border-stone-400 p-3">
      <h4 className="font-bold">{c.verb} / {c.tense}{c.polarity ? ` / ${c.polarity === "affirmative" ? "Affermativo" : "Negativo"}` : ""}</h4>
      <p>{t[c.origin]} · {c.complete ? t.rowComplete : t.rowIncomplete}</p>
      <p>{t.questions}: {c.beforeQuestionCount} → {c.afterQuestionCount}</p>
      {c.paradigm === "impersonal-single-form" ? <p>{t.singleForm}</p> : <dl className="grid grid-cols-3 gap-2">{c.persons.map(slot => <div key={slot.person} className="rounded bg-primary-soft p-2">
        <dt className="font-semibold">{slot.person}</dt><dd>{slot.before} → {slot.after}</dd>
      </div>)}</dl>}
      {c.paradigm !== "impersonal-single-form" && <p>{t.missingPersons}: {c.missingPersons.join(", ") || t.none}</p>}
    </li>)}</ul>
  </section>;
}
