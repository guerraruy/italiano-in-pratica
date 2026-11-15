import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Corrections } from "@/components/corrections";
import { ResultOverview } from "@/components/result-overview";
import { correctionAnswers, correctionBlank } from "@/lib/quiz/correction-presentation";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import type { AttemptResult } from "@/lib/attempts/result";

const questions: PublicQuestion[] = [
  { id: "correct", type: "text-input", prompt: "Domani finisco ___ preparare le valigie.\nNota: Conserva l’accento." },
  { id: "wrong", type: "text-input", prompt: "Devi restituire il libro ___ il 15 dicembre." },
  { id: "empty", type: "text-input", prompt: "Devi restituire il libro ___ il 15 dicembre." },
  { id: "variants", type: "text-input", prompt: "Io ___ a casa.", metadata: { verb: "andare", tense: "passato prossimo", person: "io" } },
  { id: "choice", type: "multiple-choice", prompt: "Scegli la frase corretta.", options: [{ id: "a", text: "Vado a Roma." }, { id: "b", text: "Vado in Roma." }] },
  { id: "imperative", type: "text-input", prompt: "Imperativo negativo di andare: tu", metadata: { verb: "andare", tense: "imperativo", person: "tu", polarity: "negative" } },
];
const result: AttemptResult = {
  total: 6, attempted: 5, correct: 3, percentage: 50,
  items: [
    { questionId: "correct", type: "text-input", answer: " DI ", correctAnswers: ["di"], correct: true, explanation: "Finire di + infinito." },
    { questionId: "wrong", type: "text-input", answer: "tra", correctAnswers: ["entro"], correct: false, explanation: "È una scadenza." },
    { questionId: "empty", type: "text-input", answer: " \t\u00a0\ufeff", correctAnswers: ["entro"], correct: false },
    { questionId: "variants", type: "text-input", answer: "SONO ANDATA", correctAnswers: ["sono andato", "sono andata"], correct: true },
    { questionId: "choice", type: "multiple-choice", answer: "b", correctAnswers: ["a"], correct: false },
    { questionId: "imperative", type: "text-input", answer: "non andare", correctAnswers: ["non andare"], correct: true },
  ],
};
const show = () => render(<Corrections questions={questions} result={result} />);

describe("conservative completed sentence", () => {
  it.each(["Domani finisco ___ preparare.", "Domani finisco … preparare.", "___ preparo.", "Scegli ___!", "Ho iniziato l’università ___ 2019.", "su + lo → ___", "Parliamo.\n→ ___ parliamo."])("replaces one clear blank preserving all other bytes: %s", main => {
    const parts = correctionBlank(main, ["di"])!;
    expect(parts).not.toBeNull();
    expect(parts.before + (main.includes("___") ? "___" : "…") + parts.after).toBe(main);
  });
  it.each([
    "Frase senza lacune.", "Parliamo…", "Parliamo... insieme.", "È ___ ___ qui.", "È ___ e … qui.",
    "Parlar___ bene.", "Parliamo ____ insieme.", "Dice «…» e ascolta.", "___ → trasformazione", "___", "___-testo",
  ])("falls back without inventing a sentence: %s", main => expect(correctionBlank(main, ["di"])).toBeNull());
  it.each([["sono andato", "Vado a Roma."], ["Vado a Roma."], ["a\nb"], ["___"]].map(answers => ({ answers })))("does not choose among or reinterpret answers $answers", ({ answers }) => {
    expect(correctionBlank("Io ___ a casa.", answers)).toBeNull();
  });
});

it("uses distinct badges, green inline correct forms and dark corrections with red submitted mistakes", () => {
  const before = JSON.stringify({ questions, result });
  show(); const cards = screen.getAllByRole("listitem");
  expect(cards[0]).toHaveTextContent("Domani finisco di preparare le valigie.");
  expect(within(cards[0]).getByText("di")).toHaveClass("text-emerald-900", "bg-emerald-50");
  expect(within(cards[0]).getByText("CORRETTA")).toHaveClass("bg-emerald-700", "text-white");
  expect(within(cards[0]).getByText(/^Nota:/)).toHaveClass("text-sm", "text-stone-600", "mt-1");
  expect(within(cards[1]).getByText("entro")).toHaveClass("text-stone-950");
  expect(within(cards[1]).getByText("tra")).toHaveClass("text-red-800");
  expect(within(cards[1]).getByText("ERRATA")).toHaveClass("bg-red-700", "text-white");
  expect(within(cards[2]).getByText("NON RISPOSTA")).toHaveClass("bg-stone-200", "text-stone-800");
  expect(within(cards[2]).getByText("entro")).toHaveClass("text-stone-950");
  for (const card of [cards[0], cards[2], cards[3], cards[5]]) expect(within(card).queryByText("✗")).toBeNull();
  expect(within(cards[3]).getByText("Altre risposte accettate: sono andato")).toBeVisible(); expect(within(cards[3]).getByText("sono andata")).toHaveClass("bg-emerald-50");
  expect(cards[3]).toHaveTextContent("Io sono andata a casa.");
  expect(cards[4]).toHaveTextContent("Vado a Roma."); expect(cards[4]).toHaveTextContent("✗ Risposta data errata: Vado in Roma.");
  expect(cards[5]).toHaveTextContent("Imperativo negativo di andare: tu"); expect(within(cards[5]).getByText("non andare").closest("strong")).toHaveClass("text-emerald-900", "bg-emerald-50");
  expect(screen.queryByText("La tua risposta")).toBeNull(); expect(screen.queryByText("Risposta corretta attesa")).toBeNull();
  expect(JSON.stringify({ questions, result })).toBe(before);
});

it("explanations start closed, are independent, have unique controls and support keyboard and tooltips", async () => {
  const user = userEvent.setup(); show();
  const buttons = screen.getAllByRole("button", { name: "Mostra spiegazione" }); expect(buttons).toHaveLength(2);
  expect(new Set(buttons.map(button => button.getAttribute("aria-controls"))).size).toBe(2);
  expect(screen.getByText("Finire di + infinito.")).not.toBeVisible();
  for (const button of buttons) { expect(button).toHaveAttribute("aria-expanded", "false"); expect(button).toHaveClass("bg-white", "border-stone-300"); }
  await user.hover(buttons[0]); expect(screen.getByRole("tooltip")).toHaveTextContent("Mostra spiegazione");
  await user.keyboard("{Escape}"); expect(screen.queryByRole("tooltip")).toBeNull();
  await user.unhover(buttons[0]); expect(screen.queryByRole("tooltip")).toBeNull();
  buttons[0].focus(); await user.keyboard("{Enter}");
  expect(buttons[0]).toHaveClass("bg-primary-soft", "border-primary");
  expect(buttons[0]).toHaveAccessibleName("Nascondi spiegazione"); expect(buttons[0]).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("tooltip")).toHaveTextContent("Nascondi spiegazione"); expect(screen.getByText("Finire di + infinito.")).toBeVisible();
  expect(screen.getByText("È una scadenza.")).not.toBeVisible();
  await user.keyboard("{Escape}"); expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard(" "); expect(screen.getByText("Finire di + infinito.")).not.toBeVisible();
  await user.click(buttons[1]); expect(screen.getByText("È una scadenza.")).toBeVisible();
});

it("filters completed outcomes locally, preserves original positions, returns to all and announces empty states", async () => {
  const user = userEvent.setup(); const { rerender } = show();
  expect(screen.getByRole("button", { name: "Tutte" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Solo errate" }));
  expect(screen.getAllByRole("heading", { level: 4 }).map(h => h.textContent)).toEqual(["Domanda 2 di 6", "Domanda 5 di 6"]);
  expect(screen.getAllByRole("listitem").map(li => li.getAttribute("value"))).toEqual(["2", "5"]);
  await user.click(screen.getByRole("button", { name: "Solo non risposte" })); expect(screen.getByRole("heading", { level: 4 })).toHaveTextContent("Domanda 3 di 6");
  rerender(<Corrections questions={[]} result={result} />); expect(screen.getByText("Nessuna domanda da mostrare con questo filtro.")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("0 correzioni mostrate");
  rerender(<Corrections questions={questions} result={result} />); await user.click(screen.getByRole("button", { name: "Tutte" })); expect(screen.getAllByRole("listitem")).toHaveLength(6);
});

it.each([[0, 0, "0 corrette", "0 errate", "12 non risposte"], [2, 5, "2 corrette", "3 errate", "7 non risposte"], [12, 12, "12 corrette", "0 errate", "0 non risposte"]])("summary separates counts for %i correct and %i attempted", (correct, attempted, yes, wrong, missing) => {
  render(<ResultOverview result={{ correct, attempted, total: 12, percentage: 16.6666666667 }} />);
  for (const label of [yes, wrong, missing]) expect(screen.getByText(label as string)).toBeVisible();
  expect(screen.getByText("16,7%")).toBeVisible(); expect(screen.getByRole("progressbar")).toHaveAttribute("value", "16.6666666667");
});

it("keeps unsafe text inert and preserves notes, transformations and all accepted alternatives", () => {
  const prompt = '<script>test</script>\n→ ___ parliamo.\nNota: È l’amica. <img src=x>';
  const { container } = render(<Corrections questions={[{ id: "x", type: "text-input", prompt }]} result={{ ...result, total: 1, items: [{ ...result.items[0], questionId: "x", correctAnswers: ["Ne", "ne"], explanation: "<script>test</script>" }] }} />);
  expect(container.querySelector("li p")?.textContent).toBe('<script>test</script>\n→ Ne parliamo.'); expect(screen.getByText('Nota: È l’amica. <img src=x>')).toBeVisible();
  expect(container.querySelector("script,img")).toBeNull();
});


it.each([
  { prompt: "Coniuga 'andare' al presente: io", metadata: { verb: "andare", tense: "presente", person: "io" }, expected: "vado" },
  { prompt: "Imperativo affermativo di andare: tu", metadata: { verb: "andare", tense: "imperativo", person: "tu", polarity: "affirmative" }, expected: "va’" },
  { prompt: "Gerundio di andare", metadata: { verb: "andare", tense: "gerundio" }, expected: "andando" },
] as const)("keeps standalone grammatical context and trusted correction for $prompt", ({ prompt, metadata, expected }) => {
  render(<Corrections questions={[{ id: "form", type: "text-input", prompt, metadata }]} result={{ ...result, total: 1, items: [{ questionId: "form", type: "text-input", answer: "errore", correct: false, correctAnswers: [expected] }] }} />);
  expect(screen.getByText(prompt)).toBeVisible(); expect(screen.getByText(expected).closest("strong")).toHaveClass("text-stone-950");
  expect(screen.getByText("errore")).toHaveClass("text-red-800"); expect(screen.getByText("ERRATA")).toBeVisible();
});


it.each([
  { prompt: "Ho iniziato l'università ___ 2019.", answers: ["nel"], completed: "Ho iniziato l'università nel 2019." },
  { prompt: "su + lo → ___", answers: ["sullo"], completed: "su + lo → sullo" },
  { prompt: "Sostituisci «del concerto» con il pronome corretto.\nParli ancora del concerto? → Sì, ___ parlo con entusiasmo.", answers: ["ne"], completed: "Sostituisci «del concerto» con il pronome corretto.\nParli ancora del concerto? → Sì, ne parlo con entusiasmo." },
  { prompt: "È l’___ di cui parlo.", answers: ["amica"], completed: "È l’amica di cui parlo." },
  { prompt: "Vedo ___amica.", answers: ["un’"], completed: "Vedo un’amica." },
  { prompt: "È ___'amico.", answers: ["l"], completed: "È l'amico." },
])("inserts a highlighted answer without changing surrounding bytes: $prompt", ({ prompt, answers, completed }) => {
  const parts = correctionBlank(prompt, answers)!; expect(parts.before + answers[0] + parts.after).toBe(completed);
  const { container } = render(<Corrections questions={[{ id: "q", type: "text-input", prompt }]} result={{ ...result, items: [{ ...result.items[0], questionId: "q", correctAnswers: answers }] }} />);
  expect(container.querySelector("li p")?.textContent).toBe(completed);
  expect(container.querySelector("li strong")).toHaveClass("rounded", "bg-emerald-50", "text-emerald-900", "align-baseline");
});

it.each([
  { prompt: "È l'___ qui.", answers: ["l'amico"] },
  { prompt: "È l’___ qui.", answers: ["l'amico"] },
  { prompt: "È l'___ qui.", answers: ["l’amico"] },
  { prompt: "È l’___ qui.", answers: ["’amico"] },
  { prompt: "È ___'amico.", answers: ["l'"] },
  { prompt: "Vedo ___amica.", answers: ["un’", "una"] },
  { prompt: "È ___ qui.", answers: ["amico", "Sono amico."] },
])("keeps incompatible alternatives and apostrophe duplication in fallback: $prompt", ({ prompt, answers }) => {
  expect(correctionBlank(prompt, answers)).toBeNull();
  const { container } = render(<Corrections questions={[{ id: "q", type: "text-input", prompt }]} result={{ ...result, items: [{ ...result.items[0], questionId: "q", correctAnswers: answers }] }} />);
  expect(container.querySelector("li p")?.textContent).toBe(prompt);
  expect([...container.querySelectorAll("li strong")].map(el => el.textContent)).toEqual(answers);
  for (const chip of container.querySelectorAll("li strong")) expect(chip).toHaveClass("bg-emerald-50");
});

it("selects display alternatives deterministically without grading or changing input order", () => {
  const answers = ["tra", "fra", "in mezzo a"]; const original = [...answers];
  expect(correctionAnswers(answers, " FRA ", true)).toEqual({ primary: "fra", alternatives: ["tra", "in mezzo a"] });
  expect(correctionAnswers(answers, "fra", false)).toEqual({ primary: "tra", alternatives: ["fra", "in mezzo a"] });
  expect(correctionAnswers(answers, "", false).primary).toBe("tra");
  expect(correctionAnswers(["è", "perché"], " PERCHE\u0301 ", true).primary).toBe("perché");
  expect(correctionAnswers(["sono andato", "sono andata"], " SONO  ANDATA ", true).primary).toBe("sono andata");
  expect(correctionAnswers(answers, "unexpected", true).primary).toBe("tra"); expect(answers).toEqual(original);
});

it("keeps the error icon decorative and supplies one accessible Italian label with exact raw text", () => {
  const raw = "  su \n" + "risposta".repeat(50);
  const { container } = render(<Corrections questions={[questions[1]]} result={{ ...result, items: [{ ...result.items[1], answer: raw }] }} />);
  const error = container.querySelector("p.text-red-800")!;
  expect(error.textContent).toBe("✗ Risposta data errata: " + raw);
  expect(within(error as HTMLElement).getByText("✗")).toHaveAttribute("aria-hidden", "true");
  expect(within(error as HTMLElement).getByText("Risposta data errata:")).toHaveClass("sr-only");
  expect(container.textContent).not.toContain("Hai scritto:");
});

it("tooltip does not persist after pointer clicks and mouse leave, without removing focus", async () => {
  const user = userEvent.setup(); show();
  const button = screen.getAllByRole("button", { name: "Mostra spiegazione" })[0];
  for (let index = 0; index < 4; index++) {
    await user.hover(button); expect(screen.getByRole("tooltip")).toBeVisible();
    await user.click(button); expect(button).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent(index % 2 === 0 ? "Nascondi spiegazione" : "Mostra spiegazione");
    await user.unhover(button); expect(screen.queryByRole("tooltip")).toBeNull(); expect(button).toHaveFocus();
  }
  await user.tab({ shift: true }); await user.tab();
  expect(button).toHaveFocus(); expect(screen.getByRole("tooltip")).toHaveTextContent("Mostra spiegazione");
  await user.keyboard("{Enter}"); expect(screen.getByRole("tooltip")).toHaveTextContent("Nascondi spiegazione");
  await user.keyboard(" "); expect(screen.getByRole("tooltip")).toHaveTextContent("Mostra spiegazione");
  await user.keyboard("{Escape}"); expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard(" "); expect(button).toHaveAttribute("aria-expanded", "true"); expect(screen.queryByRole("tooltip")).toBeNull();
  await user.click(button); await user.unhover(button); expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard("{Enter}"); expect(screen.getByRole("tooltip")).toHaveTextContent("Nascondi spiegazione");
});

it("tooltip stays hidden through touch taps and a switch from keyboard focus to touch", async () => {
  const user = userEvent.setup(); show();
  const button = screen.getAllByRole("button", { name: "Mostra spiegazione" })[0];
  for (let index = 0; index < 2; index++) {
    await user.pointer([{ keys: "[TouchA>]", target: button }, { keys: "[/TouchA]", target: button }]);
    expect(button).toHaveAttribute("aria-expanded", index % 2 === 0 ? "true" : "false");
    expect(screen.queryByRole("tooltip")).toBeNull();
  }
  await user.tab({ shift: true }); await user.tab(); expect(screen.getByRole("tooltip")).toBeVisible();
  await user.pointer([{ keys: "[TouchA>]", target: button }, { keys: "[/TouchA]", target: button }]);
  expect(button).toHaveAttribute("aria-expanded", "true"); expect(screen.queryByRole("tooltip")).toBeNull();
});
