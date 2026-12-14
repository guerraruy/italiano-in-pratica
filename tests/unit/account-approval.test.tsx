import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminStudents } from "@/components/admin-students";
import { approvalInput, approvalQuery, studentActions, type StudentAccount, type StudentPage } from "@/lib/admin/account-approval-model";
const student: StudentAccount = { id: "10000000-0000-4000-8000-000000000004", email: "sintetico@example.invalid", approval_status: "pending", email_verified: true, created_at: "2026-11-03T10:00:00Z", updated_at: "2026-11-03T10:00:00.123456Z" };
const initial: StudentPage = { students: [student], next: null, events: [] };
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => vi.unstubAllGlobals());
it("validates strict input without actor/role/target authority and preserves exact version", () => {
  const input = { expectedStatus: "pending", status: "approved", version: student.updated_at };
  expect(approvalInput.parse(input)).toEqual(input);
  for (const extra of [{ actorId: student.id }, { role: "admin" }, { id: student.id }, { success: true }, { email_verified: true }, { email_confirmed_at: student.updated_at }]) expect(approvalInput.safeParse({ ...input, ...extra }).success).toBe(false);
  for (const status of [null, "admin", "pending"]) expect(approvalInput.safeParse({ ...input, status }).success).toBe(false);
  expect(approvalQuery.parse({})).toEqual({ status: "pending" });
  expect(approvalQuery.safeParse({ status: "all" }).success).toBe(false);
});
it.each([
  ["pending", true, ["approved", "rejected"]], ["pending", false, ["rejected"]], ["approved", true, ["suspended"]],
  ["suspended", true, ["approved"]], ["suspended", false, []], ["rejected", true, []],
] as const)("offers only eligible presentation actions for %s verified=%s", (status, verified, actions) => {
  expect(studentActions({ ...student, approval_status: status, email_verified: verified })).toEqual(actions);
});
it("confirms rejection, traps/restores focus, cancels without requests then refreshes only after success", async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ success: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ students: [], events: [], next: null })));
  vi.stubGlobal("fetch", fetcher);
  render(<AdminStudents initial={initial} />);
  const trigger = screen.getByRole("button", { name: "Rifiuta" });
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Rifiuta lo studente?" });
  const cancel = within(dialog).getByRole("button", { name: "Annulla" });
  expect(cancel).toHaveFocus();
  await user.tab({ shift: true }); expect(within(dialog).getByRole("button", { name: "Conferma" })).toHaveFocus();
  await user.tab(); expect(cancel).toHaveFocus();
  await user.click(cancel); expect(trigger).toHaveFocus(); expect(fetcher).not.toHaveBeenCalled();
  await user.click(trigger); await user.click(within(dialog).getByRole("button", { name: "Conferma" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Stato dello studente aggiornato."));
  expect(screen.getByRole("status")).toHaveFocus();
  expect(screen.getByText("Nessuna richiesta in attesa.")).toBeVisible();
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ expectedStatus: "pending", version: student.updated_at, status: "rejected" });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("shows pending requests and safe conflict feedback without success or losing the row", async () => {
  let resolve!: (response: Response) => void;
  const fetcher = vi.fn().mockReturnValue(new Promise<Response>(r => { resolve = r; }));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminStudents initial={initial} />);
  await user.click(screen.getByRole("button", { name: "Approva" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("il salvataggio dei nuovi risultati e la cronologia personale");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("non vengono ancora salvati");
  await user.click(screen.getByRole("button", { name: "Conferma" }));
  expect(screen.getByRole("button", { name: "Caricamento…" })).toBeDisabled();
  expect(screen.getByRole("status")).not.toHaveTextContent("Stato dello studente aggiornato.");
  resolve(new Response("{}", { status: 409 }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Lo stato è cambiato");
  expect(screen.getByRole("alert")).toHaveFocus(); expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("heading", { name: student.email })).toBeVisible();
});
it("bounds pagination and resets cursor on status filtering; renders safe Italian states and audit", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ students: [{ ...student, approval_status: "suspended", email_verified: false }], next: null, events: [] })));
  vi.stubGlobal("fetch", fetcher);
  render(<AdminStudents initial={{ ...initial, students: [{ ...student, email_verified: false }], next: student.id }} />);
  expect(screen.getByText("Email non verificata", { exact: false })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Approva" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Pagina successiva" }));
  expect(fetcher.mock.calls[0][0]).toContain(`after=${student.id}`);
  fireEvent.change(screen.getByLabelText("Stato degli studenti"), { target: { value: "suspended" } });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(fetcher.mock.calls[1][0]).toBe("/api/admin/students?status=suspended");
  expect(screen.queryByRole("button", { name: "Riattiva" })).not.toBeInTheDocument();
});
it("translates network errors without exposing provider messages", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private token")));
  render(<AdminStudents initial={initial} />);
  await userEvent.click(screen.getByRole("button", { name: "Aggiorna la lista" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare gli studenti.");
  expect(screen.queryByText("private token")).not.toBeInTheDocument();
});

it("keeps the audit collapsed with the actor, student and privacy guidance available", async () => {
  const actor = "10000000-0000-4000-8000-000000000005";
  render(<AdminStudents initial={{ students: [], next: null, events: [{
    id: student.id, applicant_id: student.id, actor_id: actor, previous_status: "pending",
    new_status: "approved", created_at: student.created_at,
  }] }} />);
  const summary = screen.getByText("Attività amministrativa recente");
  expect(summary.closest("details")).not.toHaveAttribute("open");
  expect(screen.getByText(`Amministratore: ${actor}`)).not.toBeVisible();
  await userEvent.click(summary);
  expect(screen.getByText(`Studente: ${student.id}`)).toBeVisible();
  expect(screen.getByText(`Amministratore: ${actor}`)).toBeVisible();
  expect(screen.getByText(/senza mostrare altri dati personali/)).toBeVisible();
});
