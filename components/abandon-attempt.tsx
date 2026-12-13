"use client";

import { useRef } from "react";
import { useFeedbackRouter } from "@/components/navigation-feedback";
import { practiceIt as t } from "@/lib/strings/practice-it";

export function AbandonAttempt({ href, disabled, onAbandon }: { href: string; disabled: boolean; onAbandon: () => void }) {
  const router = useFeedbackRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} type="button" className="action-secondary mb-8" disabled={disabled}
      onClick={() => { dialog.current?.showModal(); cancel.current?.focus(); }}>{t.abandon}</button>
    <dialog ref={dialog} aria-labelledby="abandon-title" aria-describedby="abandon-description"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-stone-300 bg-white p-5 text-stone-900 backdrop:bg-black/60 [overflow-wrap:anywhere]"
      onClose={() => trigger.current?.focus()}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        if (event.shiftKey && document.activeElement === cancel.current) {
          event.preventDefault(); confirm.current?.focus();
        } else if (!event.shiftKey && document.activeElement === confirm.current) {
          event.preventDefault(); cancel.current?.focus();
        }
      }}>
      <h2 id="abandon-title" className="text-2xl font-semibold">{t.abandonTitle}</h2>
      <p id="abandon-description" className="mt-4">{t.abandonDescription}</p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button ref={cancel} type="button" className="action-secondary" onClick={() => dialog.current?.close()}>{t.continueTest}</button>
        <button ref={confirm} type="button" className="action-secondary" onClick={() => {
          // No submission or token/session mutation: discard only this mounted attempt.
          dialog.current?.close(); onAbandon(); router.push(href);
        }}>{t.confirmAbandon}</button>
      </div>
    </dialog>
  </>;
}
