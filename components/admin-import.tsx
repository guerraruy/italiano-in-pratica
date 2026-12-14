"use client";

import { Spinner } from "@/components/loading-indicator";
import Link from "@/components/page-link";
import { useState, type Dispatch, type SetStateAction } from "react";
import { AdminBatchImport } from "./admin-batch-import";
import { readDestination } from "@/lib/admin/run-json-import";
import type { ImportDestination } from "@/lib/admin/scalable-import-model";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { addedQuestionsIt, questionCountIt, scalableImportsIt } from "@/lib/strings/scalable-imports-it";

export type ImportGroupChoice = { id: string; label: string };
const selectClass = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3 text-base";

type ImportProps = {
  groups: ImportGroupChoice[];
  initialGroup?: string;
  initialDestination?: ImportDestination;
  initialError?: string;
};

export function AdminImport(props: ImportProps) {
  const [route, setRoute] = useState(props);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const routeChanged = route.initialGroup !== props.initialGroup;
  if (routeChanged && !busy && !pending && !unsaved) setRoute(props);

  return <>
    {routeChanged && unsaved && !busy && !pending && <button className="action-secondary" onClick={() => {
      if (window.confirm(scalableImportsIt.leave)) setUnsaved(false);
    }}>Apri il gruppo richiesto</button>}
    <ImportWorkspace key={route.initialGroup ?? "new"} {...route}
      busy={busy} pending={pending} unsaved={unsaved} setBusy={setBusy} setPending={setPending} setUnsaved={setUnsaved} />
  </>;
}

function ImportWorkspace({ groups, initialGroup = "", initialDestination, initialError = "", busy, pending, unsaved, setBusy, setPending, setUnsaved }: ImportProps & {
  busy: boolean;
  pending: boolean;
  unsaved: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setPending: Dispatch<SetStateAction<boolean>>;
  setUnsaved: Dispatch<SetStateAction<boolean>>;
}) {
  const [operation, setOperation] = useState(initialGroup ? "append" : "new");
  const [groupId, setGroupId] = useState(initialGroup);
  const [destination, setDestination] = useState(initialDestination);
  const [options, setOptions] = useState(groups);
  const [loadingGroup, setLoadingGroup] = useState(false);
  const [refreshPending, setRefreshPending] = useState(false);
  const [error, setError] = useState(initialError);
  const [selection, setSelection] = useState(0);
  const disabled = loadingGroup || busy || pending;
  const changes = destination?.active && destination.native?.overview?.changes;

  function rememberGroup(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("gruppo", id);
    else url.searchParams.delete("gruppo");
    window.history.replaceState(null, "", url);
  }

  async function selectGroup(id: string) {
    setSelection(previous => previous + 1);
    setRefreshPending(false);
    setGroupId(id); setDestination(undefined); setError(""); rememberGroup(id);
    if (!id) return;
    setLoadingGroup(true);
    try { setDestination(await readDestination(id)); }
    catch (error) { setError(error instanceof Error ? error.message : "Impossibile caricare il gruppo."); }
    finally { setLoadingGroup(false); }
  }

  function saved(group: ImportDestination) {
    setOperation("append"); setGroupId(group.id); setDestination(group);
    const requested = new URLSearchParams(window.location.search).get("gruppo") ?? "";
    if (requested === groupId) rememberGroup(group.id);
    setOptions(previous => previous.some(option => option.id === group.id) ? previous : [
      ...previous, { id: group.id, label: `${group.name} · Gruppo ${group.number}` },
    ]);
  }

  function confirmDestinationChange() {
    if (unsaved && !window.confirm(scalableImportsIt.leave)) return false;
    setUnsaved(false);
    return true;
  }

  return <div className="space-y-5 [overflow-wrap:anywhere]">
    <div className="space-y-2">
      <label htmlFor="import-action" className="block font-semibold">Operazione</label>
      <select id="import-action" className={selectClass} value={operation} disabled={disabled} onChange={event => {
        if (!confirmDestinationChange()) return;
        setOperation(event.target.value); void selectGroup("");
      }}>
        <option value="new">Crea un nuovo gruppo</option>
        <option value="append">Aggiungi domande a un gruppo esistente</option>
      </select>
    </div>
    {operation === "append" && <div className="space-y-2">
      <label htmlFor="import-group" className="block font-semibold">Gruppo di destinazione</label>
      <select id="import-group" className={selectClass} value={groupId} disabled={disabled} onChange={event => { if (confirmDestinationChange()) void selectGroup(event.target.value); }}>
        <option value="">Scegli un gruppo</option>
        {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </div>}
    {loadingGroup && <p role="status"><Spinner />Caricamento del gruppo…</p>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <p>Seleziona un file JSON per salvare le domande nella bozza.</p>
    {destination && <section aria-label="Situazione del gruppo" className="space-y-2 rounded-xl border border-stone-400 p-4">
      <h2 className="text-lg font-semibold">{destination.name} · Gruppo {destination.number}</h2>
      <p>{primaryCategoryLabel(destination.category)}</p>
      <p>{destination.active ? `Pubblicazione attiva: revisione ${destination.active.number} · ${questionCountIt(destination.active.count)}` : "Nessuna pubblicazione attiva."}</p>
      {refreshPending ? <p>Dati della bozza in aggiornamento.</p> : destination.draft ? <>
        <p>Bozza{destination.draft.number === null ? "" : ` · revisione ${destination.draft.number}`} · {destination.draft.count === null ? "preparazione in corso" : `${questionCountIt(destination.draft.count)} salvate nella bozza`}</p>
        {destination.draft.lastBatch !== null && <p>Ultimo lotto: {addedQuestionsIt(destination.draft.lastBatch)}.</p>}
        {changes && <p>Rispetto alla pubblicazione: {addedQuestionsIt(changes.added)}, {changes.retained} {changes.retained === 1 ? "mantenuta" : "mantenute"}, {changes.modified} {changes.modified === 1 ? "modificata" : "modificate"}, {changes.removed} {changes.removed === 1 ? "rimossa" : "rimosse"}.</p>}
      </> : <p>La prima aggiunta creerà la bozza. La pubblicazione attiva resterà invariata.</p>}
    </section>}
    <AdminBatchImport key={selection} groupId={groupId} disabled={loadingGroup || operation === "append" && !destination}
      onBusy={setBusy} onPending={setPending} onUnsaved={setUnsaved} onRefreshPending={setRefreshPending} onSaved={saved} />
    <div className="flex flex-wrap gap-3">
      {destination?.draft && <Link href={`/admin/bozze/${destination.draft.id}`} className="action-secondary">Apri la bozza</Link>}
      <Link href="/admin/importa?avanzate=1" className="action-secondary">Opzioni avanzate</Link>
    </div>
  </div>;
}
