"use client";

import { useEffect, useRef, useState } from "react";
import type { ProgressSource } from "@/lib/study/progress";
import { lessonState, theoryKey, validMarks, type LessonState, type TheoryChange, type TheoryMarks } from "@/lib/theory/progress";

export type TheoryIdentity = { source: ProgressSource; owner?: string };
const unavailable = "Progressi non disponibili. Ricarica la pagina per riprovare.";
const stale = "I progressi sono cambiati. Controlla la valutazione prima di riprovare.";

function localMarks(): TheoryMarks {
  const stored = localStorage.getItem(theoryKey);
  if (stored === null) return {};
  const data: unknown = JSON.parse(stored);
  if (!validMarks(data)) throw new Error();
  return data;
}

async function remote(owner: string | undefined, change?: TheoryChange, signal?: AbortSignal): Promise<TheoryMarks> {
  if (!owner) throw new Error();
  const response = await fetch("/api/teoria/progressi", {
    cache: "no-store", signal, headers: { "X-Study-Owner": owner, ...(change && { "Content-Type": "application/json" }) },
    ...(change && { method: "POST", keepalive: true, body: JSON.stringify(change) }),
  });
  if (!response.ok) throw new Error(String(response.status));
  const data: unknown = await response.json();
  if (!validMarks(data)) throw new Error();
  return data;
}

// Identity changes remount the consumer. Never fall back to another account or
// the guest store when an authenticated request fails.
export function useTheoryProgress({ source, owner }: TheoryIdentity) {
  const [marks, setMarks] = useState<TheoryMarks>({});
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState("");
  const loading = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const inMemory = useRef(source === "session");

  useEffect(() => {
    async function refresh() {
      if (locked.current || inMemory.current) return;
      loading.current?.abort();
      const request = new AbortController();
      loading.current = request;
      try {
        const data = source === "guest" ? localMarks() : await remote(owner, undefined, request.signal);
        if (!request.signal.aborted) {
          setMarks(data);
          setReady(true);
          setWarning("");
        }
      } catch {
        if (request.signal.aborted) return;
        setMarks({});
        if (source === "guest") {
          inMemory.current = true;
          setReady(true);
          setWarning("Memoria del browser non disponibile. Le modifiche restano solo in questa pagina.");
        } else {
          setReady(false);
          setWarning(unavailable);
        }
      }
    }
    const storage = (event: StorageEvent) => { if (!event.key || event.key === theoryKey) void refresh(); };
    void refresh();
    if (source === "guest") window.addEventListener("storage", storage);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      loading.current?.abort();
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [source, owner]);

  async function change(slug: string, state: LessonState | null) {
    const expected = lessonState(marks, slug);
    if (locked.current || expected === state || (!ready && source !== "session")) return;
    locked.current = true;
    loading.current?.abort();
    try {
      if (source === "account") {
        setSaving(true);
        setMarks(await remote(owner, { slug, expected, state }));
        setWarning("");
      } else {
        const previous = inMemory.current ? marks : localMarks();
        if (lessonState(previous, slug) !== expected) {
          setMarks(previous);
          setWarning(stale);
          return;
        }
        const next = { ...previous };
        if (state === null) delete next[slug];
        else next[slug] = state;
        if (!inMemory.current) {
          if (Object.keys(next).length) localStorage.setItem(theoryKey, JSON.stringify(next));
          else localStorage.removeItem(theoryKey);
          setWarning("");
        }
        setMarks(next);
      }
    } catch (error) {
      setWarning("Modifica non confermata. Controlla i progressi prima di riprovare.");
      if (source === "account") {
        try {
          setMarks(await remote(owner));
          if (error instanceof Error && error.message === "409") setWarning(stale);
        } catch {
          setMarks({});
          setReady(false);
          setWarning(unavailable);
        }
      }
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  return { marks, ready: ready || source === "session", saving, change, warning };
}
