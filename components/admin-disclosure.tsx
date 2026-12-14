"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

type Props = {
  label: string;
  children: ReactNode;
  global?: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
};

export function AdminDisclosure({ label, children, triggerRef, global = false }: Props) {
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const localTrigger = useRef<HTMLButtonElement>(null);
  const trigger = triggerRef ?? localTrigger;
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [above, setAbove] = useState(false);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, trigger]);

  return <div ref={root} className="relative">
    <button type="button" ref={trigger} aria-label={label} aria-expanded={open} aria-controls={panelId}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-base font-semibold text-slate-600 hover:bg-primary-soft hover:text-primary-ink aria-expanded:bg-primary-soft"
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        setAbove(rect.top > window.innerHeight - rect.bottom && window.innerHeight - rect.bottom < (global ? 340 : 210));
        if (global) setMounted(true);
        setOpen(!open);
      }}>
      {global && label}
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
        {global ? <path d="m6 9 6 6 6-6" strokeWidth="2"/> : <path d="M5 12h.1M12 12h.1M19 12h.1" strokeWidth="4"/>}
      </svg>
    </button>
    <div id={panelId} hidden={!open}
      className={`absolute right-0 z-20 max-h-[45dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white text-left text-base text-slate-800 shadow-lg ${above ? "bottom-full" : "top-full"} ${global ? "w-[min(21rem,calc(100vw-3rem))] space-y-3 p-4" : "w-[min(16rem,calc(100vw-5rem))] p-2"}`}>
      {/* Keep export and sign-out state alive if the panel closes during a request. */}
      {(mounted || open) && children}
    </div>
  </div>;
}
