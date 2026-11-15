import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { Practice } from "@/components/practice";
import { genericSubjects } from "@/tests/fixtures/practice-setup";
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => vi.unstubAllGlobals());
it("opens without losing answers, traps focus, cancels at the same question and abandons without grading", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    envelope: "signed", attemptId: "attempt", edition: { id: "edition", number: 1, title: "Gruppo" },
    revisionId: "revision", filters: {}, expiresAt: Date.now() / 1000 + 7200,
    questions: [{ id: "q1", type: "text-input", prompt: "Prima" }, { id: "q2", type: "text-input", prompt: "Seconda" }],
  }), { status: 201 }));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Practice editionId="edition" subject={genericSubjects[0]} categoryHref="/catalogo/categorie/grammar%3Aarticoli" />);
  expect(screen.queryByRole("button", { name: "Abbandona il test" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  await user.type(await screen.findByLabelText(/^La tua risposta(?: alla domanda \d+)?$/), "prima risposta");
  await user.click(screen.getByRole("button", { name: "Successiva" }));
  await user.type(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/), "seconda risposta");
  const trigger = screen.getByRole("button", { name: "Abbandona il test" });
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Vuoi abbandonare il test?" });
  const cancel = within(dialog).getByRole("button", { name: "Continua il test" });
  const confirm = within(dialog).getByRole("button", { name: "Abbandona e torna ai gruppi" });
  expect(cancel).toHaveFocus();
  expect(dialog).toHaveAccessibleDescription("Le risposte inserite andranno perse. Il test non verrà valutato.");
  expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("seconda risposta");
  await user.tab({ shift: true }); expect(confirm).toHaveFocus();
  await user.tab(); expect(cancel).toHaveFocus();
  await user.click(cancel); expect(trigger).toHaveFocus();
  expect(screen.getByRole("heading", { name: "Domanda 2 di 2" })).toBeInTheDocument();
  expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("seconda risposta");
  await user.click(trigger);
  // Native Escape closes the dialog in browsers; jsdom requires dispatching close.
  fireEvent(dialog, new Event("cancel", { cancelable: true })); (dialog as HTMLDialogElement).close(); expect(trigger).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Precedente" }));
  expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("prima risposta");
  await user.click(trigger); await user.click(confirm);
  expect(push).toHaveBeenCalledExactlyOnceWith("/catalogo/categorie/grammar%3Aarticoli");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Risultato del test")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeInTheDocument();
  const unload = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
});
