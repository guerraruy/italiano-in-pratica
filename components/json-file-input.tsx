"use client";

import { useEffect, useRef, useState, type ChangeEventHandler } from "react";

/** Keep native file selection/FormData while owning the visible Italian copy. */
export function JsonFileInput({ id, name, disabled = false, required = false, onChange }: {
  id: string; name?: string; disabled?: boolean; required?: boolean;
  onChange?: ChangeEventHandler<HTMLInputElement>;
}) {
  const input = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [filename, setFilename] = useState("");
  const [selection, setSelection] = useState(0);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (restoreFocus.current && !disabled) { button.current?.focus(); restoreFocus.current = false; }
  }, [disabled, selection]);
  return <div className="min-w-0 space-y-2">
    <input ref={input} id={id} name={name} type="file" accept=".json,application/json" hidden
      required={required} disabled={disabled} onInvalid={event => {
        event.preventDefault(); setInvalid(true); button.current?.focus();
      }} onChange={event => {
        setFilename(event.currentTarget.files?.[0]?.name ?? ""); setSelection(value => value + 1); setInvalid(false);
        restoreFocus.current = true; onChange?.(event);
      }} />
    <button ref={button} type="button" className="action-secondary" disabled={disabled}
      aria-describedby={`${id}-filename${invalid ? ` ${id}-error` : ""}`}
      onClick={() => input.current?.click()}>Scegli file JSON</button>
    <p id={`${id}-filename`} aria-live="polite" className="break-all">{filename || "Nessun file selezionato"}</p>
    {invalid && <p id={`${id}-error`} role="alert" className="text-red-800">Seleziona un file JSON.</p>}
  </div>;
}
