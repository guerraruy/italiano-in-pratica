"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { it } from "@/lib/strings/it";
import styles from "./app-shell.module.css";

export function AccountMenu({ children }: { children: ReactNode }) {
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function close() { setOpen(false); }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    window.addEventListener("popstate", close);
    const wide = window.matchMedia?.("(min-width: 44rem)");
    wide?.addEventListener("change", close);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      window.removeEventListener("popstate", close);
      wide?.removeEventListener("change", close);
    };
  }, [open]);

  return <div ref={root} className={styles.secondary} onKeyDown={event => {
    if (open && event.key === "Escape") {
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button type="button" className={styles.toggle} ref={trigger} aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen(!open)}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
        <path d={open ? "M6 6l12 12M6 18 18 6" : "M3 6h18M3 12h18M3 18h18"} />
      </svg>
      {it.menu}
    </button>
    {/* Keep one server-selected set of links, including during pending navigation. */}
    <div id={panelId} className={styles.utilities} onClick={event => {
      if (open && event.target instanceof Element && event.target.closest("a")) {
        setOpen(false);
        if (event.detail === 0) trigger.current?.focus();
      }
    }}>
      {children}
    </div>
  </div>;
}
