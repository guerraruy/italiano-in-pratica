"use client";
import { Spinner } from "@/components/loading-indicator";
import { abuseIt } from "@/lib/strings/abuse-it";
import { useEffect, useRef, useState } from "react";
import { approvalIt as t } from "@/lib/strings/account-approval-it";
import { studentActions, studentPageSchema, type ApprovalStatus, type StudentAccount, type StudentPage } from "@/lib/admin/account-approval-model";
import { adminPanel } from "./admin-panel";
const date = (value: string) => new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Rome" }).format(new Date(value));
export function AdminStudents({ initial }: { initial: StudentPage }) {
  const [page, setPage] = useState(initial);
  const [status, setStatus] = useState<ApprovalStatus>("pending");
  const [after, setAfter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<{ student: StudentAccount; status: "approved" | "rejected" | "suspended" } | null>(null);
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error || message) feedback.current?.focus(); }, [error, message, busy]);
  useEffect(() => { if (choice) { dialog.current?.showModal(); cancel.current?.focus(); } }, [choice]);
  async function load(nextStatus: ApprovalStatus, cursor: string | null) {
    const query = new URLSearchParams({ status: nextStatus });
    if (cursor) query.set("after", cursor);
    const response = await fetch(`/api/admin/students?${query}`, { credentials: "same-origin", cache: "no-store", redirect: "error" });
    if (!response.ok) throw new Error(t.unavailable);
    const result = studentPageSchema.safeParse(await response.json());
    if (!result.success) throw new Error(t.unavailable);
    setPage(result.data); setStatus(nextStatus); setAfter(cursor);
  }
  async function refresh(nextStatus = status, cursor = after) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setMessage("");
    try { await load(nextStatus, cursor); } catch { setError(t.unavailable); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (!choice || lock.current) return;
    lock.current = true; setBusy(true); setError(""); setMessage("");
    // Close before feedback mounts; no modal traps focus on a failed request.
    dialog.current?.close();
    try {
      const response = await fetch(`/api/admin/students/${choice.student.id}`, { method: "POST", credentials: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedStatus: choice.student.approval_status, version: choice.student.updated_at, status: choice.status }) });
      if (!response.ok) {
        setError(response.status === 429 ? abuseIt.limited : response.status === 409 ? t.conflict : response.status === 401 || response.status === 403 ? "Non hai i permessi per questa operazione. Accedi di nuovo." : t.uncertain);
        return;
      }
      const result = await response.json();
      if (result?.success !== true) throw new Error();
      setMessage(t.success);
      try { await load(status, after); } catch { setError(`${t.success} ${t.unavailable}`); setMessage(""); }
    } catch { setError(t.uncertain); }
    finally { lock.current = false; setBusy(false); setChoice(null); }
  }
  return <div className="space-y-4 wrap-anywhere" aria-busy={busy}>
    <section aria-label={t.title} className={adminPanel}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-1 p-3 sm:flex sm:items-center sm:gap-3 sm:px-5">
        <label className="col-span-2 font-semibold text-slate-700" htmlFor="student-status">{t.filter}</label>
        <select id="student-status" value={status} disabled={busy} className="min-h-11 min-w-0 rounded-lg border border-slate-400 bg-white px-2 text-base sm:px-3"
          onChange={event => void refresh(event.target.value as ApprovalStatus, null)}>
          {Object.entries(t.status).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button type="button" className="action-secondary min-w-36 px-2 py-2 sm:ml-auto sm:px-3" disabled={busy} onClick={() => void refresh()}>
          {busy && <Spinner />}{busy ? t.loading : t.refresh}
        </button>
      </div>
      <p ref={feedback} tabIndex={-1} role={error ? "alert" : "status"}
        className={error || message ? `border-t border-slate-200 px-4 py-2 ${error ? "text-red-800" : "text-primary-ink"}` : "sr-only"}>{error || message}</p>
      {!page.students.length ? <p className="border-t border-slate-200 px-4 py-9 text-center font-semibold">
        {status === "pending" ? t.pendingEmpty : t.empty}
      </p> : <ul className="divide-y divide-slate-200 border-t border-slate-200" aria-label="Elenco studenti">{page.students.map(student => <li key={student.id}>
        <article className="grid items-center gap-x-4 gap-y-1.5 px-3 py-3 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto]" aria-label={student.email}>
          <div className="min-w-0">
            <h2 className="text-lg leading-tight font-semibold">{student.email}</h2>
            <p className="mt-1 text-slate-700">
              <strong className="rounded-md bg-slate-100 px-1.5 py-0.5 text-sm text-slate-800">{t.status[student.approval_status]}</strong>
              {" · "}{student.email_verified ? t.verified : t.unverified}
            </p>
            <p className="text-slate-600">{t.registered}: <time dateTime={student.created_at}>{date(student.created_at)}</time></p>
            {!student.email_verified && ["pending", "suspended"].includes(student.approval_status) && <p>{t.verificationRequired}</p>}
            {student.approval_status === "rejected" && <p>{t.rejectedPolicy}</p>}
          </div>
          <div className="flex flex-wrap gap-2 md:justify-end">{studentActions(student).map(action => <button key={action} type="button" className="action-secondary px-3 py-2" disabled={busy}
            onClick={event => { opener.current = event.currentTarget; setChoice({ student, status: action }); }}>
            {action === "approved" && student.approval_status === "suspended" ? t.action.reactivate : t.action[action]}
          </button>)}</div>
        </article>
      </li>)}</ul>}
      {(after || page.next) && <nav aria-label="Pagine degli studenti" className="flex flex-wrap gap-2 border-t border-slate-200 p-3 sm:px-5">
        {after && <button className="action-secondary px-3 py-2" disabled={busy} onClick={() => void refresh(status, null)}>{t.first}</button>}
        {page.next && <button className="action-secondary px-3 py-2" disabled={busy} onClick={() => void refresh(status, page.next)}>{t.next}</button>}
      </nav>}
    </section>
    <details className={`group ${adminPanel}`}>
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-3 font-semibold hover:bg-slate-50 sm:px-5">
        {t.history}
        <svg aria-hidden="true" className="shrink-0 group-open:rotate-180" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6"/>
        </svg>
      </summary>
      <div className="space-y-3 border-t border-slate-200 px-3 py-3 sm:px-5">
        <p className="text-slate-600">Ultime 30 modifiche. Gli identificativi distinguono studenti e amministratori senza mostrare altri dati personali.</p>
        {!page.events.length && <p>{t.noHistory}</p>}
        <ol className="divide-y divide-slate-200">{page.events.map(event => <li key={event.id} className="py-2">
          <p>{t.status[event.previous_status]} → {t.status[event.new_status]}</p>
          <p>{t.target}: {event.applicant_id}</p><p>{t.actor}: {event.actor_id}</p>
          <time dateTime={event.created_at}>{date(event.created_at)}</time>
        </li>)}</ol>
      </div>
    </details>
    <dialog ref={dialog} aria-labelledby="student-confirm-title" aria-describedby="student-confirm-description"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-stone-300 bg-white p-5 text-stone-900 backdrop:bg-black/60 [overflow-wrap:anywhere]"
      onClose={() => { opener.current?.focus(); }} onCancel={() => setChoice(null)}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        if (event.shiftKey && document.activeElement === cancel.current) { event.preventDefault(); confirm.current?.focus(); }
        else if (!event.shiftKey && document.activeElement === confirm.current) { event.preventDefault(); cancel.current?.focus(); }
      }}>
      <h2 id="student-confirm-title" className="text-2xl font-semibold">{choice && (choice.status === "approved" && choice.student.approval_status === "suspended" ? t.action.reactivate : t.action[choice.status])} lo studente?</h2>
      <p className="mt-3">{choice?.student.email}</p>
      <p id="student-confirm-description" className="mt-3">{choice && t.confirmDescription[choice.status]}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button ref={cancel} type="button" className="action-secondary" onClick={() => { dialog.current?.close(); setChoice(null); }}>{t.cancel}</button>
        <button ref={confirm} type="button" className="action-primary" onClick={() => void submit()}>{t.confirm}</button>
      </div>
    </dialog>
  </div>;
}
