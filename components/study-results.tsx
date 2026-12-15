import { type ReactNode } from "react";
import { studyIt as t } from "@/lib/strings/study-it";
import { compactStudyForms, type StudySlot, type StudyTable, type studyAnswerStatus } from "@/lib/study/conjugations";
import { Indicator, type Detail } from "./study-progress";
import s from "./study-results.module.css";

type Status = ReturnType<typeof studyAnswerStatus>;
type Result = { status: Status; value: string; bits?: string };

function ExpectedForms({ verb, table, slot }: { verb: string; table: StudyTable; slot: StudySlot }) {
  const forms = compactStudyForms(verb, table.tense, slot);
  return <>{forms.primary.join(" · ")}{forms.rare.map((form, index) => <span key={form}>
    {forms.primary.length || index ? " · " : ""}{form} <span className="text-sm">({t.rare})</span>
  </span>)}</>;
}

const marks = {
  correct: { path: "M5 12l4 4L19 6", label: t.correct, count: "Corrette" },
  incorrect: { path: "M6 6l12 12M18 6L6 18", label: t.incorrect, count: "Errate" },
  empty: { path: "M5 12h14", label: t.blank, count: "Vuote" },
};

function Mark({ status }: { status: Status }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" width="16" height="16">
    <path d={marks[status].path} />
  </svg>;
}

export function StudyCounts({ results }: { results: Result[] }) {
  const counts = { correct: 0, incorrect: 0, empty: 0 };
  for (const result of results) counts[result.status]++;
  return <span className={s.counts}>{(["correct", "incorrect", "empty"] as const).map(status =>
    <span key={status} data-status={status}><Mark status={status} />
      <span className="sr-only">{marks[status].count}: </span>{counts[status]}
    </span>)}</span>;
}

export function StudyResults({ verb, table, title, displayTitle, results, compact, open, reset, children }: {
  verb: string; table: StudyTable; title: string; displayTitle: string; results: Result[];
  compact: boolean; open?: (detail: Detail) => void; reset: ReactNode; children: ReactNode;
}) {
  const history = open && results.some(result => result.bits);
  return <section aria-label={title} className={s.card}>
    <header>
      <h3><span>{verb}</span> <span>{displayTitle}</span></h3>
      <div className={s.tools}><StudyCounts results={results} />{reset}</div>
    </header>
    {children}
    <div className={s.body}>
      <table aria-label={verb + " · " + title}>
        <thead><tr>
          <th scope="col">{t.expected}</th>
          <th scope="col">{t.response}</th>
          {history && <th className={s.history} scope="col">{compact ? "Livello" : "Ultime 5"}</th>}
        </tr></thead>
        <tbody>{table.slots.map((slot, index) => {
          const { status, value, bits } = results[index];
          const person = slot.person ?? t.single;
          return <tr key={person}>
            <th scope="row"><div className={s.expected}>
              <span>{person}</span>
              <strong><ExpectedForms verb={verb} table={table} slot={slot} /></strong>
            </div></th>
            <td><div className={s.answer} data-status={status}>
              <span className={s.mark}><Mark status={status} /></span>
              <span className="sr-only">{marks[status].label}</span>
              {status === "incorrect" && <span className={s.mistake}>{value.trim()}</span>}
            </div></td>
            {history && <td className={s.history}>{bits && <Indicator bits={bits}
              title={verb + " · " + title + " · " + person} compact={compact} open={open} />}</td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
