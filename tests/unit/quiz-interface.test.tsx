import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Practice } from "@/components/practice";
import { QuestionPrompt } from "@/components/question-prompt";
import { QuestionControls } from "@/components/question-controls";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import { genericSubjects } from "@/tests/fixtures/practice-setup";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());
const identification: PublicQuestion = { id: "identify", type: "text-input", prompt: "Scrivi il pronome diretto atono per «lui».", metadata: { category: "direct-unstressed", pronounVariant: "lui" } };
const questions: PublicQuestion[] = [identification, { id: "complete", type: "text-input", prompt: "Completa: Ho visto Luca e ___ ho salutato.", metadata: identification.metadata }, { id: "choice", type: "multiple-choice", prompt: "Scegli.", options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }] }];
async function begin(items = questions) {
  const attempt: PublicAttempt = { envelope: "signed", attemptId: "id", edition: { id: "edition", number: 1, title: "Gruppo" }, revisionId: "revision", filters: {}, createdAt: Date.now() / 1000, expiresAt: Date.now() / 1000 + 7200, questions: items };
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(attempt), { status: 201 }));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<Practice editionId="edition" subject={genericSubjects[0]} />);
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  await screen.findByRole("heading", { name: `Domanda 1 di ${items.length}` });
  return { user, fetcher };
}
describe("quiz-interface", () => {
  it.each(["lui", "«lui»"])("emphasizes only an exact metadata-backed identification template (%s)", (target) => {
    const prompt = `Scrivi il pronome diretto atono per ${target}.`;
    const { container } = render(<QuestionPrompt question={{ ...identification, prompt }} />);
    expect(container.querySelector("#question-prompt")?.textContent).toBe(prompt);
    expect(container.querySelector("#question-prompt")).toHaveClass("sr-only");
    expect(container.querySelector("[aria-hidden=true]")?.textContent).not.toContain("Scrivi il pronome");
    expect(container.querySelectorAll("strong")).toHaveLength(2);
    expect(screen.getByText("diretto atono").tagName).toBe("STRONG");
    expect(screen.getByText("lui")).toHaveClass("text-primary-ink");
  });
  it.each([
    { ...identification, metadata: undefined },
    { ...identification, metadata: { category: "indirect-stressed", pronounVariant: "lui" as const } },
    { ...identification, prompt: "Scrivi il pronome diretto atono per «lui». Poi completa la frase." },
    { ...identification, prompt: "<script>alert('ciao')</script>" },
    questions[1], questions[2],
  ])("preserves arbitrary, mismatched and sentence-completion prompts verbatim: $prompt", (question) => {
    const { container } = render(<QuestionPrompt question={question} />);
    expect(container.querySelector("p")?.textContent).toBe(question.prompt);
    expect(container.querySelector("strong,script")).toBeNull();
  });
  it("keeps shared preview controls unfocused by default", () => {
    render(<QuestionControls question={identification} answer="" onChange={vi.fn()} />);
    expect(screen.getByRole("textbox")).not.toHaveFocus();
  });
  it("removes ordinary redundant copy, labels by position, autofocuses and updates answered counts", async () => {
    const { user } = await begin();
    const input = screen.getByRole("textbox", { name: "La tua risposta alla domanda 1" });
    expect(input).toHaveFocus(); expect(input).toHaveAttribute("placeholder", "Scrivi qui la risposta…");
    expect(screen.queryByText(/Hai due ore/)).not.toBeInTheDocument();
    expect(screen.queryByText("Da rispondere")).not.toBeInTheDocument();
    expect(screen.queryByText("La tua risposta")).not.toBeInTheDocument();
    expect(screen.queryByText(/Scrivi la risposta completa/)).not.toBeInTheDocument();
    expect(screen.getByText("0 / 3 risposte")).toBeInTheDocument();
    await user.type(input, "lo"); expect(screen.getByText("1 / 3 risposte")).toBeInTheDocument();
    await user.clear(input); expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0");
    await user.type(input, "  È l'amica  ");
    await user.click(screen.getByRole("button", { name: "Successiva" }));
    expect(screen.getByRole("textbox", { name: "La tua risposta alla domanda 2" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Precedente" }));
    expect(input).not.toBeInTheDocument();
    const restored = screen.getByRole("textbox", { name: "La tua risposta alla domanda 1" });
    expect(restored).toHaveFocus(); expect(restored).toHaveValue("  È l'amica  ");
    await user.type(restored, "!"); expect(screen.getByText("1 / 3 risposte")).toBeInTheDocument();
  });
  it("advances one question with Enter, ignores composition/repeats, focuses type transitions and never grades", async () => {
    const { user, fetcher } = await begin();
    const input = screen.getByRole("textbox");
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    expect(input).toHaveFocus();
    await user.type(input, "lo{Enter}");
    const second = screen.getByRole("textbox", { name: "La tua risposta alla domanda 2" });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: "Enter", repeat: true }); expect(second).toHaveFocus();
    await user.type(second, "l'ho{Enter}");
    expect(screen.getByRole("heading", { name: "Domanda 3 di 3" })).toHaveFocus();
    const radio = screen.getByRole("radio", { name: "lo" }); radio.focus();
    fireEvent.keyDown(radio, { key: "Enter" }); expect(radio).toHaveFocus();
    expect(screen.queryByText("Controlla prima di inviare")).not.toBeInTheDocument();
    await user.keyboard(" "); expect(radio).toBeChecked();
    expect(screen.getByText("3 / 3 risposte")).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("final text Enter opens focused review, retains incomplete markers and requires explicit submission", async () => {
    const { user, fetcher } = await begin(questions.slice(0, 2));
    await user.click(screen.getByRole("button", { name: "Successiva" }));
    await user.type(screen.getByRole("textbox"), "lo{Enter}");
    expect(screen.getByRole("heading", { name: "Controlla prima di inviare" })).toHaveFocus();
    expect(screen.getByText("Da rispondere")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Modifica: domanda 2" }));
    expect(screen.getByRole("textbox")).toHaveFocus(); expect(screen.getByRole("textbox")).toHaveValue("lo");
    await user.click(screen.getByRole("button", { name: "Precedente" }));
    const review = screen.getByRole("button", { name: "Vai al riepilogo" }); review.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Controlla prima di inviare" })).toHaveFocus();
  });
  it("does not refocus or advance behind the abandonment dialog, then restores opener focus", async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
    const { user, fetcher } = await begin();
    await user.type(screen.getByRole("textbox"), "lo");
    const trigger = screen.getByRole("button", { name: "Abbandona il test" }); await user.click(trigger);
    const dialog = screen.getByRole("dialog");
    const cancel = within(dialog).getByRole("button", { name: "Continua il test" }); expect(cancel).toHaveFocus();
    // Even an injected event at the background field cannot advance through the modal.
    fireEvent.keyDown(screen.getByRole("textbox", { hidden: true }), { key: "Enter" });
    expect(cancel).toHaveFocus();
    await user.click(cancel); expect(trigger).toHaveFocus();
    expect(screen.getByRole("textbox")).toHaveValue("lo"); expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
