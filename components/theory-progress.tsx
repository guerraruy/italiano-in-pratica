"use client";

import { useRef } from "react";
import { lessonState, ratings, type LessonState } from "@/lib/theory/progress";
import { useTheoryProgress, type TheoryIdentity } from "./use-theory-progress";
import styles from "./theory-progress.module.css";

const states = {
  new: { title: "Da studiare", path: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0" },
  studied: { title: "Studiata", path: "M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h12M9 10l2 2 4-5" },
  review: { title: "Da ripassare", hint: "Ho ancora molti dubbi", path: "M3 4v6h6M3 10a9 9 0 1 1 2 8" },
  practice: { title: "Da consolidare", hint: "Mi serve un po’ di pratica", path: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M13 21h8" },
  mastered: { title: "Acquisita", hint: "So applicare la regola", path: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6" },
};

function StateIcon({ state }: { state: LessonState | null }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={states[state ?? "new"].path} />
  </svg>;
}

export function LessonBadge({ state, id }: { state: LessonState | null; id: string }) {
  return <span id={id} className={styles.badge} data-state={state ?? "new"}>
    <StateIcon state={state} />{states[state ?? "new"].title}
  </span>;
}

export function LessonProgress({ slug, ...identity }: TheoryIdentity & { slug: string }) {
  const { marks, ready, saving, warning, change } = useTheoryProgress(identity);
  const checkbox = useRef<HTMLInputElement>(null);
  const current = lessonState(marks, slug);
  const notice = identity.source === "guest" ? "Progressi salvati in questo browser." :
    identity.source === "account" ? "Progressi sincronizzati con il tuo account." :
    "Le modifiche restano in questa pagina. Per sincronizzarle serve un account verificato e approvato.";
  return <section className={styles.panel} aria-label="I miei progressi nella lezione">
    <div className={styles.heading}>
      <label><input ref={checkbox} type="checkbox" checked={!!current} disabled={!ready} aria-disabled={!ready || saving}
        onChange={event => void change(slug, event.target.checked ? "studied" : null)} />Lezione studiata</label>
      {current && current !== "studied" && <button type="button" className={styles.clear} disabled={!ready} aria-disabled={!ready || saving}
        onClick={() => { if (saving) return; checkbox.current?.focus(); void change(slug, "studied"); }}>Rimuovi valutazione</button>}
    </div>
    <fieldset disabled={!ready} aria-disabled={!ready || saving}>
      <legend>Come valuti la tua preparazione?</legend>
      <div className={styles.choices}>
        {ratings.map(rating => <button key={rating} type="button" data-state={rating} aria-pressed={current === rating} aria-disabled={!ready || saving}
          onClick={() => void change(slug, rating)}>
          <span><StateIcon state={rating} />{states[rating].title}</span>
          <small>{states[rating].hint}</small>
          {current === rating && <svg className={styles.check} aria-hidden="true" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m3 10 5 5 9-10" /></svg>}
        </button>)}
      </div>
    </fieldset>
    {warning ? <p role="alert" className={styles.warning}>{warning}</p> :
      <p role="status">{saving ? "Salvataggio in corso…" : !ready ? "Caricamento dei progressi…" : <>
        <span className="sr-only">{states[current ?? "new"].title}. </span>{notice}
      </>}</p>}
  </section>;
}
