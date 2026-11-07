import Link from "next/link";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Practice } from "@/components/practice";
import { QuestionControls } from "@/components/question-controls";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

const attempt: PublicAttempt = {
  envelope: "opaque-signed-context", attemptId: "attempt", edition: { id: "edition", number: 1, title: "Versione 1" },
  revisionId: "revision", filters: {}, createdAt: Date.now() / 1000, expiresAt: Date.now() / 1000 + 7200,
  questions: [
    { id: "q1", type: "multiple-choice", prompt: "Scegli il pronome.", options: [{ id: "b", text: "gli" }, { id: "a", text: "lo" }] },
    { id: "q2", type: "text-input", prompt: "Completa la frase." },
  ],
};
import { genericSubjects, verbSubjects } from "@/tests/fixtures/practice-setup";
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
afterEach(() => vi.unstubAllGlobals());
async function start() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  await screen.findByText("Domanda 1 di 2");
  return user;
}
async function fillAndReview(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("radio", { name: "lo" }));
  await user.click(screen.getByRole("button", { name: "Successiva" }));
  await user.type(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/), "È l'amica");
  await user.click(screen.getByRole("button", { name: "Vai al riepilogo" }));
}
describe("question-controls", () => {
  it("preserves server option order, one selection, and plain imported text", () => {
    const change = vi.fn();
    const q = { ...attempt.questions[0], prompt: "<script>test</script>" };
    const { rerender } = render(<QuestionControls question={q} answer="b" onChange={change} />);
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["b", "a"]);
    fireEvent.click(screen.getByRole("radio", { name: "lo" }));
    expect(change).toHaveBeenCalledWith("a");
    rerender(<QuestionControls question={q} answer="a" onChange={change} />);
    expect(screen.getByRole("radio", { name: "lo" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "gli" })).not.toBeChecked();
  });
  it("keeps typed accents/apostrophes without browser correction and suppresses Enter", () => {
    const change = vi.fn();
    render(<QuestionControls question={attempt.questions[1]} answer="" onChange={change} />);
    const input = screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/);
    fireEvent.change(input, { target: { value: "  È l'amica  " } });
    expect(change).toHaveBeenCalledWith("  È l'amica  ");
    expect(input).toHaveAttribute("autocorrect", "off");
    expect(input).toHaveAttribute("spellcheck", "false");
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  });
  it("shows only supplied filter options and starts anonymously with selected filters", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(attempt, 201)); vi.stubGlobal("fetch", fetcher);
    render(<Practice editionId="edition" subject={verbSubjects[0]} />);
    const user = userEvent.setup();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText("Verbo"), "andare");
    await start();
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ editionId: "edition", filters: { family: ["conjugation"], verb: ["andare"] }, attemptSize: "all", expectedCount: 6 });
  });
  it("blocks a stale unavailable filter value before calling the start API", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const { rerender } = render(<Practice editionId="edition" subject={verbSubjects[0]} />);
    const user = userEvent.setup(); await user.selectOptions(screen.getByLabelText("Verbo"), "andare");
    rerender(<Practice editionId="edition" subject={{ ...verbSubjects[0], selections: [] }} />);
    await user.click(screen.getByRole("button", { name: "Inizia il test" }));
    expect(screen.getByRole("alert")).toHaveTextContent("combinazioni di verbo e tempo non sono complete");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("navigates, preserves responses, announces progress, reviews and hands off only after explicit submission", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json(attempt, 201)).mockResolvedValueOnce(json({ total: 2, items: [] })); vi.stubGlobal("fetch", fetcher);
    render(<Practice editionId="edition" subject={genericSubjects[0]} />);
    const user = await start();
    await user.click(screen.getByRole("button", { name: "Vai al riepilogo" }));
    expect(screen.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
    expect(screen.getAllByText("Da rispondere")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Modifica: domanda 1" }));
    await fillAndReview(user);
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "2");
    await user.click(screen.getByRole("button", { name: "Modifica: domanda 2" }));
    expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("È l'amica");
    await user.keyboard("{Enter}"); expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Controlla prima di inviare" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Modifica: domanda 2" }));
    await user.click(screen.getByRole("button", { name: "Precedente" }));
    expect(screen.getByRole("radio", { name: "lo" })).toBeChecked();
    expect(screen.getByRole("heading", { name: "Domanda 1 di 2" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Vai al riepilogo" }));
    await user.click(screen.getByRole("button", { name: "Conferma e invia il test" }));
    await screen.findByText("Test completato");
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ envelope: attempt.envelope, answers: [{ questionId: "q1", answer: "a" }, { questionId: "q2", answer: "È l'amica" }] });
    expect(screen.queryByText(/Risposte corrette/)).not.toBeInTheDocument();
  });
  it("translates empty/incomplete selection failures and supports retry without starting twice", async () => {
    const fetcher = vi.fn().mockResolvedValue(json({}, 400)); vi.stubGlobal("fetch", fetcher);
    render(<Practice editionId="edition" subject={genericSubjects[0]} />);
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "Inizia il test" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nessuna selezione completa");
    fetcher.mockRejectedValueOnce(new Error("private technical detail"));
    await user.click(screen.getByRole("button", { name: "Inizia il test" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Controlla la connessione"));
    expect(screen.queryByText(/private technical detail/)).not.toBeInTheDocument();
  });
  it("retains answers on network failure, blocks concurrent submissions and handles invalid/expired envelopes", async () => {
    let rejectRequest!: (error: Error) => void;
    const fetcher = vi.fn().mockResolvedValueOnce(json(attempt, 201)).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    vi.stubGlobal("fetch", fetcher); render(<Practice editionId="edition" subject={genericSubjects[0]} />);
    const user = await start(); await fillAndReview(user);
    await user.click(screen.getByRole("button", { name: "Conferma e invia il test" }));
    expect(screen.getByRole("button", { name: "Invio in corso…" })).toBeDisabled();
    expect(fetcher).toHaveBeenCalledTimes(2);
    rejectRequest(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le risposte sono ancora qui");
    expect(screen.getByText("La tua risposta: È l'amica")).toBeInTheDocument();
    fetcher.mockResolvedValueOnce(json({ error: "Il tentativo non è valido o è scaduto. Inizia un nuovo test." }, 400));
    await user.click(screen.getByRole("button", { name: "Conferma e invia il test" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Dura due ore"));
    expect(screen.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
  });
  it("treats prototype-like stable question IDs as unanswered and handles local expiry", async () => {
    const special = { ...attempt, expiresAt: Date.now() / 1000 - 1, questions: [{ id: "constructor", type: "text-input" as const, prompt: "Scrivi." }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(special, 201)));
    render(<Practice editionId="edition" subject={genericSubjects[0]} />);
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "Inizia il test" }));
    await screen.findByText("Domanda 1 di 1");
    expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("");
    expect(screen.getByRole("alert")).toHaveTextContent("Dura due ore");
    await user.type(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/), "risposta");
    await user.click(screen.getByRole("button", { name: "Vai al riepilogo" }));
    expect(screen.getByText("La tua risposta: risposta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
  });
  it("warns on unfinished reload and allows cancelling a link navigation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(attempt, 201)));
    render(<><Link href="/catalogo">Catalogo</Link><Practice editionId="edition" subject={genericSubjects[0]} /></>);
    const user = await start();
    const unload = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(true);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("link", { name: "Catalogo" })); expect(confirm).toHaveBeenCalled();
  });
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
