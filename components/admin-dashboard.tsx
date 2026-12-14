"use client";

import Link from "@/components/page-link";
import { useRouter } from "next/navigation";
import { AdminDiscardDialog, type DiscardTarget, type DiscardResult } from "./admin-discard-dialog";
import { useCallback, useRef, useState } from "react";
import type { getAdminCatalog } from "@/lib/admin/catalog";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { adminIt } from "@/lib/strings/admin-it";
import { editionLifecycleIt } from "@/lib/strings/edition-lifecycle-it";
import { importIt } from "@/lib/strings/import-it";
import { revisionsIt } from "@/lib/strings/revisions-it";
import { AdminDisclosure } from "./admin-disclosure";
import { adminPanel, normalizeAdminSearch } from "./admin-panel";

type Catalog = Awaited<ReturnType<typeof getAdminCatalog>>;
type Quiz = Catalog[number];
type Edition = Quiz["editions"][number];
type Row = { id: string; title: string; category: string; edition: Edition | null };

const menuLink = "flex min-h-11 items-center rounded-lg px-3 font-medium hover:bg-primary-soft hover:text-primary-ink";
const badge = "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm leading-tight font-semibold before:size-1.5 before:shrink-0 before:rounded-full before:bg-current";
const desktopColumns = "sm:grid-cols-[minmax(0,1fr)_minmax(10.5rem,22%)_11.5rem_44px]";
const visibilityStyle = {
  published: "bg-emerald-50 text-emerald-800",
  unpublished: "bg-slate-100 text-slate-700",
  archived: "bg-stone-100 text-stone-700",
};

function groupName(edition: Edition) {
  return `Gruppo ${edition.number}${edition.displayName ? " · " + edition.displayName : ""}`;
}

const feedback = {
  success: "Bozza scartata. La versione pubblicata è rimasta invariata.",
  changed: "La bozza è cambiata. Controlla il gruppo prima di riprovare.",
  unavailable: "Operazione non disponibile. Controlla lo stato del gruppo e riprova.",
  unknown: "Esito non confermato. Aggiorna la pagina e controlla il gruppo prima di riprovare.",
};

function GroupRow({ row, onDiscard }: { row: Row; onDiscard: (target: DiscardTarget) => void }) {
  const { title, edition } = row;
  const trigger = useRef<HTMLButtonElement>(null);
  if (!edition) return <article className="px-4 py-3 wrap-anywhere"><h3 className="text-lg leading-tight font-semibold">{title}</h3>
    <p className="text-base leading-snug text-slate-600">{adminIt.noEditions}</p></article>;

  const canImport = edition.visibility !== "archived" && (edition.draftId || edition.visibility === "published");
  const base = `/admin/versioni/${edition.id}`;
  return <article aria-label={`${title} · ${groupName(edition)}`}
    className={`grid grid-cols-[minmax(0,1fr)_auto_44px] items-center gap-x-1 gap-y-1 px-2 py-2 hover:bg-slate-50 sm:px-4 ${desktopColumns}`}>
    <div className="col-span-2 min-w-0 pl-1 wrap-anywhere sm:col-span-1">
      <h3 className="text-lg leading-tight font-semibold">{title}</h3>
      <p className="mt-0.5 text-base leading-snug text-slate-600">{groupName(edition)}</p>
    </div>
    <div className="row-start-2 flex flex-wrap items-center gap-1 pl-1 sm:row-start-auto">
      <span className={`${badge} ${visibilityStyle[edition.visibility]}`}>{adminIt.visibility[edition.visibility]}</span>
      {edition.hasDraft && <span className={`${badge} bg-amber-100 text-amber-900`}>Bozza</span>}
    </div>
    {canImport && <Link href={`/admin/importa?gruppo=${edition.id}`}
      className="col-span-2 col-start-2 row-start-2 inline-flex min-h-11 items-center justify-self-end gap-1.5 rounded-lg px-1 text-base font-semibold text-primary-ink hover:bg-primary-soft sm:col-span-1 sm:col-start-3 sm:row-start-1">
      <svg aria-hidden="true" className="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={edition.draftId ? "M4 15 15 4l5 5L9 20H4ZM13 6l5 5" : "M5 12h14M12 5v14"}/>
      </svg>
      {edition.draftId ? "Continua la bozza" : "Aggiungi domande"}
    </Link>}
    <div className="col-start-3 row-start-1 sm:col-start-4">
      <AdminDisclosure triggerRef={trigger} label={`Altre azioni · ${title} · ${groupName(edition)}`}>
        <Link className={menuLink} href={`${base}/gestione`}>{editionLifecycleIt.title}</Link>
        {edition.draftId && <Link className={menuLink} href={`/admin/bozze/${edition.draftId}`}>{importIt.preview}</Link>}
        <Link className={menuLink} href={`${base}/revisioni`}>{revisionsIt.title}</Link>
        {edition.visibility === "published" && edition.hasDraft && edition.canDiscard && edition.draftId &&
          <div className="mt-1 border-t border-slate-200 pt-1">
            <button type="button" aria-haspopup="dialog"
              className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 font-semibold text-red-700 hover:bg-red-50"
              onClick={() => {
                if (trigger.current && edition.draftId) onDiscard({
                  groupId: edition.id, draftId: edition.draftId, title, number: edition.number, trigger: trigger.current,
                });
              }}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
              </svg>
              Scarta bozza
            </button>
          </div>}
      </AdminDisclosure>
    </div>
  </article>;
}

export function AdminDashboard({ quizzes }: { quizzes: Catalog }) {
  const [query, setQuery] = useState("");
  const [draftsOnly, setDraftsOnly] = useState(false);
  const allGroupsFilter = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [target, setTarget] = useState<DiscardTarget>();
  const [result, setResult] = useState<DiscardResult>();
  const message = useRef<HTMLParagraphElement>(null);
  const close = useCallback((outcome?: DiscardResult) => {
    setTarget(undefined);
    setResult(outcome);
    if (outcome) router.refresh();
    requestAnimationFrame(() => {
      if (outcome) message.current?.focus();
      else target?.trigger.focus();
    });
  }, [router, target]);
  const words = normalizeAdminSearch(query).split(" ");
  const rows = quizzes.flatMap<Row>(quiz => {
    const category = quiz.category ? primaryCategoryLabel(quiz.category) : "";
    const base = { title: quiz.title, category };
    return quiz.editions.length
      ? quiz.editions.map(edition => ({ ...base, edition, id: edition.id }))
      : [{ ...base, edition: null, id: quiz.id }];
  }).filter(({ title, category, edition }) => {
    const text = normalizeAdminSearch([title, category, edition && groupName(edition)].join(" "));
    return words.every(word => text.includes(word));
  });
  const drafts = rows.filter(row => row.edition?.hasDraft);
  const shown = draftsOnly ? drafts : rows;
  const total = rows.filter(row => row.edition).length;

  return <section id="test" aria-label={adminIt.list} className={adminPanel}>
      <div className="flex flex-col justify-between gap-3 p-3 sm:flex-row sm:items-center sm:px-5">
        <label className="relative flex min-w-0 items-center sm:w-1/2 sm:max-w-md">
          <svg aria-hidden="true" className="absolute left-3 text-slate-500" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6"/></svg>
          <input type="search" aria-label="Cerca test, categoria o gruppo" placeholder="Cerca test, categoria o gruppo"
            value={query} onChange={event => setQuery(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-400 pr-2 pl-10 text-base placeholder:text-slate-500" />
        </label>
        <div role="group" aria-label="Filtra i gruppi" className="flex rounded-xl bg-slate-100 p-1">
          {[false, true].map(mode => <button key={String(mode)} ref={mode ? undefined : allGroupsFilter} type="button" aria-pressed={draftsOnly === mode}
            onClick={() => setDraftsOnly(mode)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-base font-semibold whitespace-nowrap text-slate-600 aria-pressed:bg-white aria-pressed:text-primary-ink aria-pressed:shadow-sm">
            {mode ? "Con bozza" : "Tutti"} <span className="rounded-md bg-slate-100 px-1.5 text-sm">{mode ? drafts.length : total}</span>
          </button>)}
        </div>
      </div>
      {target && <AdminDiscardDialog target={target} onClose={close} />}
      {result && <p ref={message} tabIndex={-1} role={result === "success" ? "status" : "alert"}
        className={`mx-3 mb-3 rounded-lg px-3 py-2 font-medium ${result === "success" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}>
        {feedback[result]}
      </p>}
      <span className="sr-only" aria-live="polite">{shown.length === 1 ? "Un risultato" : `${shown.length} risultati`}</span>
      {shown.length > 0 ? <>
        <div aria-hidden="true" className={`hidden gap-1 border-y border-slate-200 bg-slate-50 px-4 py-2 text-[15px] leading-5 font-semibold text-slate-600 sm:grid ${desktopColumns}`}>
          <span className="pl-1">Test e gruppo</span><span className="pl-1">Stato</span><span className="text-right">Azioni</span>
        </div>
        <div className="divide-y divide-slate-200">{shown.map(row => <GroupRow key={row.id} row={row} onDiscard={setTarget} />)}</div>
      </> : <div className="p-4 text-center">
        <p>{quizzes.length ? "Nessun risultato." : adminIt.empty}</p>
        {(query || draftsOnly) && <button type="button" className="min-h-11 font-semibold text-primary-ink"
          onClick={() => {
            setQuery("");
            setDraftsOnly(false);
            allGroupsFilter.current?.focus();
          }}>Azzera filtri</button>}
      </div>}
  </section>;
}
