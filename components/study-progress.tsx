"use client";

import { useEffect, useId, useRef } from "react";
import { levels, summarize, type Scope, type VerbScore } from "@/lib/study/progress";
import { studyIt as t } from "@/lib/strings/study-it";
import s from "./study-progress.module.css";

export type Detail = { kind: "help" } | { kind: "row"; title: string; bits: string } | { kind: "clear"; scope: Scope | null };
type Open = (detail: Detail) => void;

const paths = {
  ok: "M5 12l4 4L19 6", bad: "M6 6l12 12M6 18L18 6",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  retry: "M3 11a9 9 0 1 1 2.7 7.4M3 4v7h7",
  bars: "M5 19v-5m7 5V9m7 10V4", more: "M5 9l7 7 7-7",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9.5 9a2.5 2.5 0 1 1 4 2c-1.5 1-1.5 1.5-1.5 2.5M12 17v.1",
};
export function ProgressIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={name === "ok" || name === "bad" ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function sequenceLabel(bits: string) {
  const { correct, total } = summarize(bits);
  return correct + (correct === 1 ? " corretta" : " corrette") + " su " + total +
    ". Dalla meno recente alla più recente, " + [...bits].map(b => b === "1" ? "corretta" : "errata").join(", ") + ".";
}

function Mark({ bit }: { bit: string }) {
  return <span aria-hidden="true" className={bit === "1" ? s.ok : bit === "0" ? s.bad : s.blank}>
    {bit !== "-" && <ProgressIcon name={bit === "1" ? "ok" : "bad"} />}</span>;
}
function Sequence({ bits }: { bits: string }) {
  return <span className={s.track}>{[...bits.padStart(5, "-")].map((b, i) => <Mark key={i} bit={b} />)}</span>;
}
function Level({ level }: { level: number }) {
  return <span className={s.level} data-tier={level}>{levels[level]}</span>;
}

export function Indicator({ bits, title, compact, open }: { bits: string; title: string; compact: boolean; open: Open }) {
  const label = title + ". " + sequenceLabel(bits);
  return <button type="button" className={s.indicator} aria-haspopup="dialog" title={label} aria-label={label}
    onClick={() => open({ kind: "row", title, bits })}>
    {compact ? <Level level={summarize(bits).level} /> : <Sequence bits={bits} />}
  </button>;
}

export function ProgressBar({ compact, setCompact, open }: { compact: boolean; setCompact: (value: boolean) => void; open: Open }) {
  return <div className={s.bar}>
    <button className={s.help} type="button" aria-haspopup="dialog" onClick={() => open({ kind: "help" })}>
      <span>Ultime 5 risposte <ProgressIcon name="help" /></span>
      <small>{compact ? "Dopo 5 tentativi" : "Più recente a destra"}</small>
    </button>
    <div className={s.legend}>{compact ? "Livello per forma" : <><Mark bit="1" /> Corretta <Mark bit="0" /> Errata</>}</div>
    <div className={s.segment} role="group" aria-label="Visualizzazione dei progressi">
      <button type="button" aria-pressed={!compact} onClick={() => setCompact(false)}><ProgressIcon name="clock" />Sequenza</button>
      <button type="button" aria-pressed={compact} onClick={() => setCompact(true)}><ProgressIcon name="bars" />Sintesi</button>
    </div>
  </div>;
}

export function Reset({ scope, open, busy }: { scope: Scope | null; open: Open; busy: boolean }) {
  const name = scope ? "Azzera le statistiche di " + scope.verb + " · " + scope.tense : "Azzera tutte le statistiche";
  return <button type="button" disabled={busy} className={scope ? s.reset : s.global} aria-label={name} title={name}
    aria-haspopup="dialog" onClick={() => open({ kind: "clear", scope })}>
    <ProgressIcon name="trash" />{scope ? "Azzera" : name}
  </button>;
}

export function ProgressDialog({ detail, close, clear }: { detail: Detail; close: () => void; clear: (scope: Scope | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    cancel.current?.focus();
    return () => node.close();
  }, []);
  const title = detail.kind === "row" ? detail.title : detail.kind === "help" ? "Come leggere i progressi" :
    detail.scope ? "Azzerare queste statistiche?" : "Azzerare tutte le statistiche?";
  return <dialog ref={dialog} className={s.dialog} aria-labelledby={id} aria-describedby={id + "-body"}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => {
      if (event.target === dialog.current) {
        const rect = dialog.current.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
      }
    }}>
    <header><h2 id={id}>{title}</h2><button type="button" onClick={close} aria-label="Chiudi"><ProgressIcon name="bad" /></button></header>
    <div id={id + "-body"} className={s.explain}>
      {detail.kind === "help" ? <>
        <p>Ogni riga conserva le ultime cinque risposte verificate per quella forma. La più recente è a destra.</p>
        <Sequence bits="011" />
        <p>Qui hai sbagliato una volta e poi hai risposto bene due volte. I cerchi vuoti sono posti ancora liberi.</p>
        {["0 su 5", "1 o 2 su 5", "3 su 5", "4 su 5", "5 su 5"].map((n, i) =>
          <div className={s.spread} key={n}><Level level={i} />{n}</div>)}
        <p>Con meno di cinque risposte vedrai «Pochi dati». Se non hai mai provato, la riga resta senza indicatore.</p>
        <p>In «Già studiati» contano le risposte corrette sul totale delle risposte conservate, fino a cinque per forma.</p>
      </> : detail.kind === "row" ? <>
        <div className={s.spread}><Sequence bits={detail.bits} /><Level level={summarize(detail.bits).level} /></div>
        <p>{sequenceLabel(detail.bits)}</p>
      </> : <>
        {detail.scope ? <>
          <strong>{detail.scope.verb} · {detail.scope.tense}</strong>
          <p>{detail.scope.tense === "imperativo" ? "Saranno eliminati i risultati di tutte le persone per l’imperativo affermativo e negativo." :
            ["gerundio", "participio passato"].includes(detail.scope.tense) ? "Verranno azzerati solo i risultati di questa forma." :
              "Verranno azzerati i risultati di tutte le persone per questo verbo e questo tempo."}</p>
          <p>Gli altri verbi, gli altri tempi e le risposte in corso resteranno invariati.</p>
        </> : <>
          <p>Saranno eliminati i risultati di tutti i verbi e di tutti i tempi, anche quelli non selezionati o nascosti dai filtri.</p>
          <p>La selezione e le risposte in corso resteranno invariate.</p>
        </>}
        <div className={s.actions}><button type="button" ref={cancel} onClick={close}>Annulla</button>
          <button type="button" onClick={() => { close(); clear(detail.scope); }}>{detail.scope ? "Azzera" : "Azzera tutto"}</button></div>
      </>}
    </div>
  </dialog>;
}

export function StudiedVerb({ verb, score, checked, toggle, expanded, expand, open, busy }: {
  verb: string; score: VerbScore; checked: boolean; toggle: () => void;
  expanded: boolean; expand: () => void; open: Open; busy: boolean;
}) {
  const { correct, total, rate, level } = score;
  return <div className={s.entry}>
    <div className={s.verb}>
      <label><input type="checkbox" checked={checked} aria-label={verb} onChange={toggle} />
        <b>{verb}</b><span aria-hidden="true" className={s.meter} data-tier={level}><i style={{ width: Math.max(rate * 100, 6) + "%" }} /></span>
        <Level level={level} />
      </label>
      <button type="button" onClick={expand} aria-expanded={expanded} aria-label={"Dettagli di " + verb + ", " + correct + (correct === 1 ? " corretta su " : " corrette su ") + total}>
        <ProgressIcon name="more" />
      </button>
    </div>
    {expanded && <div className={s.details}>
      <p>{correct} {correct === 1 ? "risposta corretta" : "risposte corrette"} su {total} · fino a 5 per forma</p>
      {Array.from(score.tenses).map(([tense, rows]) => <section key={tense}>
        <div className={s.spread}><h4>{tense}</h4><Reset scope={{ verb, tense }} open={open} busy={busy} /></div>
        {rows.map(({ person, polarity, bits }, index) => <div key={String(polarity) + person}>
          {polarity && polarity !== rows[index - 1]?.polarity && <h5>{polarity === "affirmative" ? t.affirmative : t.negative}</h5>}
          <div className={s.spread}><span>{person ?? t.single}</span><Sequence bits={bits} /><span className="sr-only">{sequenceLabel(bits)}</span></div>
        </div>)}
      </section>)}
    </div>}
  </div>;
}
