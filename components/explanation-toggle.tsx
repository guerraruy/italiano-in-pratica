"use client";

import { useEffect, useId, useRef, useState } from "react";
import { practiceIt as t } from "@/lib/strings/practice-it";

export function ExplanationToggle({ explanation }: { explanation: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const pointerFocus = useRef(false);
  const [dismissed, setDismissed] = useState(false);
  const label = open ? t.hideExplanation : t.showExplanation;
  const tooltip = (hovered || keyboardFocused) && !dismissed;
  useEffect(() => {
    if (!tooltip) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") setDismissed(true); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [tooltip]);
  return <>
    <div className="relative col-start-3 row-start-1 justify-self-end self-start"
      onPointerEnter={event => { if (event.pointerType !== "touch") { setHovered(true); setDismissed(false); } }}
      onPointerLeave={() => setHovered(false)}>
      <button type="button" className={`inline-flex h-11 w-11 items-center justify-center rounded-lg border ${open ? "border-primary bg-primary-soft text-primary-ink" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"}`}
        aria-label={label} aria-expanded={open} aria-controls={`${id}-explanation`} aria-describedby={tooltip ? `${id}-tooltip` : undefined}
        onPointerDown={event => {
          pointerFocus.current = true;
          setKeyboardFocused(false);
          if (event.pointerType === "touch") setHovered(false);
        }}
        onFocus={() => { setKeyboardFocused(!pointerFocus.current); setDismissed(false); }}
        onBlur={() => { pointerFocus.current = false; setKeyboardFocused(false); }}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            pointerFocus.current = false;
            setKeyboardFocused(true);
          }
        }}
        onClick={() => setOpen(value => !value)}>
        <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full border border-stone-500 text-sm font-bold">?</span>
      </button>
      {tooltip && <span id={`${id}-tooltip`} role="tooltip" className="absolute top-full right-0 z-10 w-max max-w-48 rounded-md bg-stone-900 px-3 py-2 text-sm text-white">{label}</span>}
    </div>
    <div id={`${id}-explanation`} hidden={!open} className="col-span-3 mt-2 whitespace-pre-wrap text-base leading-relaxed text-stone-700">{explanation}</div>
  </>;
}
