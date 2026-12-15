"use client";

import { useEffect, useRef, useState } from "react";
import {
  clearProgress, recordProgress, storageKey, studyRows, validProgress, maxVerbsPerRequest,
  type Progress, type ProgressAction, type ProgressSource, type ResponseRow, type Scope, type Snapshot,
} from "@/lib/study/progress";

const api = "/api/studio/progressi";
function guestHistory(): Progress {
  const saved = window.localStorage.getItem(storageKey);
  if (!saved) return {};
  const data: unknown = JSON.parse(saved);
  if (!validProgress(data)) throw new Error();
  return data;
}

async function remote(owner?: string, input?: { token: string; action: ProgressAction }, signal?: AbortSignal): Promise<Snapshot> {
  const result = await fetch(api, {
    cache: "no-store", signal,
    headers: { ...(owner && { "X-Study-Owner": owner }), ...(input && { "Content-Type": "application/json" }) },
    ...(input && { method: "POST", body: JSON.stringify(input) }),
  });
  if (!result.ok) throw new Error(String(result.status));
  const value = await result.json();
  if (typeof value?.token !== "string" || !validProgress(value.history)) throw new Error();
  return value;
}

// Bound each call both by the number of published verbs read and by encoded size.
function batches(rows: ResponseRow[]) {
  const result: ResponseRow[][] = [];
  const encoder = new TextEncoder();
  let verbs = new Set<string>(), bytes = 0;
  let batch: ResponseRow[] = [];
  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(row)).length + 1;
    if ((!verbs.has(row.verb) && verbs.size >= maxVerbsPerRequest) || bytes + size > 1_900_000) {
      result.push(batch); batch = []; verbs = new Set(); bytes = 0;
    }
    batch.push(row); verbs.add(row.verb); bytes += size;
  }
  if (batch.length) result.push(batch);
  return result;
}

export function useStudyProgress(source: ProgressSource, owner?: string) {
  const [history, setHistory] = useState<Progress>({});
  const [busy, setBusy] = useState(source === "account");
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState("");
  const locked = useRef(false);
  const token = useRef("");
  const available = useRef(true);
  const loading = useRef<AbortController | null>(null);

  useEffect(() => {
    const refresh = async () => {
      if (locked.current || source === "session" || !available.current) return;
      loading.current?.abort();
      const request = new AbortController();
      loading.current = request;
      try {
        const snapshot = source === "guest" ? { token: "", history: guestHistory() } : await remote(owner, undefined, request.signal);
        if (!request.signal.aborted) {
          token.current = snapshot.token;
          setHistory(snapshot.history);
          setWarning("");
        }
      } catch {
        if (request.signal.aborted) return;
        if (source === "guest") available.current = false;
        token.current = "";
        setHistory({});
        setWarning(source === "guest" ? "Memoria del browser non disponibile. I progressi restano solo in questa pagina." :
          "Statistiche non disponibili. Puoi continuare a studiare senza salvare i risultati.");
      } finally {
        if (!request.signal.aborted) setBusy(false);
      }
    };
    void refresh();
    const storage = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) void refresh(); };
    if (source === "guest") window.addEventListener("storage", storage);
    if (source === "account") window.addEventListener("focus", refresh);
    return () => {
      loading.current?.abort();
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", refresh);
    };
  }, [source, owner]);

  async function change(action: ProgressAction, published: ReturnType<typeof studyRows> = []) {
    if (locked.current || (action.kind === "verify" && !action.rows.length)) return;
    locked.current = true;
    loading.current?.abort();
    setNotice("");
    try {
      if (source === "account") {
        if (!token.current) { setWarning("Risultati non salvati. Ricarica la pagina per riprovare."); return; }
        setBusy(true);
        const commands: ProgressAction[] = action.kind === "clear" ? [action] :
          batches(action.rows).map(rows => ({ kind: "verify", rows }));
        for (const command of commands) {
          const saved = await remote(owner, { token: token.current, action: command });
          token.current = saved.token;
          setHistory(saved.history);
        }
        setWarning("");
      } else {
        const persistent = source === "guest" && available.current;
        const previous = persistent ? guestHistory() : history;
        const next = action.kind === "clear" ? clearProgress(previous, action.scope) : recordProgress(previous, action.rows, published);
        if (persistent) {
          try {
            if (Object.keys(next).length) window.localStorage.setItem(storageKey, JSON.stringify(next));
            else window.localStorage.removeItem(storageKey);
          } catch {
            if (action.kind === "clear") throw new Error();
            available.current = false;
            setWarning("Salvataggio non riuscito. I nuovi risultati restano solo in questa pagina.");
          }
        }
        setHistory(next);
      }
      if (action.kind === "clear") setNotice(action.scope ?
        "Statistiche azzerate per " + action.scope.verb + " · " + action.scope.tense + "." : "Tutte le statistiche sono state azzerate.");
    } catch (error) {
      if (source === "account") {
        token.current = "";
        try {
          const fresh = await remote(owner);
          setHistory(fresh.history); token.current = fresh.token;
        } catch { setHistory({}); }
      }
      const changed = error instanceof Error && error.message === "409";
      setWarning(changed ? "Le statistiche sono cambiate. Verifica i dati aggiornati prima di riprovare." :
        "Aggiornamento delle statistiche non confermato. Controlla i progressi prima di riprovare.");
    } finally { locked.current = false; setBusy(false); }
  }

  function verify(published: ReturnType<typeof studyRows>, answers: string[]) {
    const rows = published.flatMap(({ verb, tense, person, polarity }, index) => {
      const answer = answers[index]?.trim();
      return answer ? [{ verb, tense, polarity, person, answer }] : [];
    });
    setNotice("");
    void change({ kind: "verify", rows }, published);
  }
  return { history, busy, notice, warning, verify, clear: (scope: Scope | null) => change({ kind: "clear", scope }) };
}
