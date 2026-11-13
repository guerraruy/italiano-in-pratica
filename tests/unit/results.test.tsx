import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Results } from "@/components/results";
import { Practice } from "@/components/practice";
import { resultsAttempt as attempt, resultsResponse as result } from "@/tests/fixtures/results";

import { genericSubjects } from "@/tests/fixtures/practice-setup";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
afterEach(() => vi.unstubAllGlobals());
const show = (override = result) => render(<Results attempt={attempt} result={override} busy={false} error="" onRetry={vi.fn()} />);
async function completed() {
  const user = userEvent.setup();
  render(<Practice editionId="edition" subject={genericSubjects[0]} />);
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  expect(screen.queryByText("Correzioni")).not.toBeInTheDocument();
  expect(screen.queryByText("Il complemento oggetto richiede «lo»." )).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "gli" }));
  await user.click(screen.getByRole("button", { name: "Successiva" }));
  await user.type(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/), "Sono andata");
  await user.click(screen.getByRole("button", { name: "Correggi il test" }));
  await screen.findByRole("heading", { name: "Test completato" });
  return user;
}
describe("results", () => {
  it("announces trusted score/counts, preserves raw percentage and formats Italian fractions", () => {
    // Deliberately differs from client-derived 1/2: the server DTO is authoritative.
    const dto = { ...result, percentage: 83.33333333333334 };
    show(dto);
    expect(screen.getAllByRole("status")[0].textContent).toContain("1 risposta corretta su 2");
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("83,3%");
    expect(screen.getByText("1 risposta errata")).toBeInTheDocument();
    expect(screen.getByText("Risposte inviate: 2 su 2")).toBeInTheDocument();
    expect(dto.percentage).toBe(83.33333333333334);
    expect(screen.getByRole("heading", { name: "Test completato" })).toHaveFocus();
  });
  it.each([0, 50, 100])("formats boundary/integer percentage %s without decimal noise", (percentage) => {
    show({ ...result, percentage }); expect(screen.getByText(`${percentage}%`)).toBeInTheDocument();
  });
  it.each(["", " \t "])("renders missing choice/text answers %j after grading while keeping key validation strict", (blank) => {
    const dto = { ...result, attempted: 0, correct: 0, percentage: 0, items: result.items.map(item => ({ ...item, answer: blank, correct: false })) };
    const { rerender } = show(dto);
    expect(screen.getByRole("heading", { name: "Correzioni" })).toBeVisible();
    expect(screen.getAllByText("Nessuna risposta")).toHaveLength(2);
    expect(screen.getByText("Risposte inviate: 0 su 2")).toBeVisible();
    expect(dto.items.every(item => item.answer === blank)).toBe(true);
    const bad = { ...dto, items: dto.items.map(item => item.type === "multiple-choice" ? { ...item, correctAnswers: ["foreign"] } : item) };
    rerender(<Results attempt={attempt} result={bad} busy={false} error="" onRetry={vi.fn()} />);
    expect(screen.queryByRole("heading", { name: "Correzioni" })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Non è stato possibile visualizzare");
  });
  it("matches original question order, resolves choice labels, preserves alternatives and omits absent explanations", () => {
    show({ ...result, items: [...result.items].reverse() });
    const list = screen.getAllByRole("list")[0];
    const rows = within(list).getAllByRole("listitem").filter((row) => within(row).queryByRole("heading"));
    expect(within(rows[0]).getByText(attempt.questions[0].prompt)).toBeInTheDocument();
    expect(within(rows[0]).getByText("gli")).toBeInTheDocument();
    expect(within(rows[0]).getByText("lo")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Risposta errata")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Risposta corretta")).toHaveClass("text-emerald-900");
    expect(within(rows[0]).getByText("Risposta errata")).toHaveClass("text-red-800");
    expect(within(rows[1]).getByText("Risposta corretta")).toHaveTextContent("✓");
    expect(within(rows[0]).getByText("Risposta errata")).toHaveTextContent("✗");
    expect(within(rows[1]).getByText("Sono andata")).toBeInTheDocument();
    expect(within(rows[1]).getByText("sono andato")).toBeInTheDocument();
    expect(within(rows[1]).getByText("sono andata")).toBeInTheDocument();
    expect(screen.getAllByText("Spiegazione")).toHaveLength(1);
    expect(screen.queryByText("option-a")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Torna al catalogo" })).toHaveAttribute("href", "/catalogo");
  });
  it("fails gracefully with missing corrections instead of exposing IDs or editable answers", () => {
    show({ ...result, items: [] });
    expect(screen.getByRole("alert")).toHaveTextContent("Non è stato possibile visualizzare");
    expect(screen.queryByText("Correzioni")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
  it("renders imported text inert with meaningful accents/apostrophes and long content", () => {
    show({ ...result, items: result.items.map((item) => ({ ...item, explanation: "È l'amica. <script>test</script> " + "testo".repeat(500) })) });
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getAllByText(/È l'amica/)).toHaveLength(2);
  });
  it("starts a fresh retry preserving trusted edition/filters and clears answers, score and corrections", async () => {
    const next = { ...attempt, envelope: "signed-new", attemptId: "new" };
    const fetcher = vi.fn().mockResolvedValueOnce(json(attempt, 201)).mockResolvedValueOnce(json(result)).mockResolvedValueOnce(json(next, 201));
    vi.stubGlobal("fetch", fetcher);
    const user = await completed();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Riprova" }));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ editionId: attempt.edition.id, filters: attempt.filters, previousEnvelope: attempt.envelope });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("heading", { name: "Domanda 1 di 2" })).toHaveFocus();
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0");
    expect(screen.getByRole("radio", { name: "gli" })).not.toBeChecked();
    expect(screen.queryByText("50%")).not.toBeInTheDocument();
    expect(screen.queryByText("Correzioni")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Successiva" }));
    expect(screen.getByLabelText(/^La tua risposta(?: alla domanda \d+)?$/)).toHaveValue("");
  });
  it("locks duplicate retries and preserves results on network failure with Italian feedback", async () => {
    let reject!: (error: Error) => void;
    const fetcher = vi.fn().mockResolvedValueOnce(json(attempt, 201)).mockResolvedValueOnce(json(result)).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    vi.stubGlobal("fetch", fetcher); const user = await completed();
    const retry = screen.getByRole("button", { name: "Riprova" });
    fireEvent.click(retry); fireEvent.click(retry);
    expect(fetcher).toHaveBeenCalledTimes(3); expect(retry).toBeDisabled();
    reject(new Error("private details"));
    expect(await screen.findByRole("alert")).toHaveTextContent("I risultati sono ancora qui");
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("Correzioni")).toBeInTheDocument();
    expect(screen.queryByText("private details")).not.toBeInTheDocument();
    fetcher.mockResolvedValueOnce(json({}, 400));
    await user.click(screen.getByRole("button", { name: "Riprova" }));
    expect(screen.getByRole("alert")).toHaveTextContent("torna al catalogo");
  });
});

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
