import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QuestionPrompt } from "@/components/question-prompt";
import { QuestionControls } from "@/components/question-controls";
import type { PublicQuestion } from "@/lib/quiz/public-question";
const pronoun = { category: "direct-unstressed", pronounVariant: "lui" as const };
const conjugation = { verb: "andare", tense: "presente", person: "voi" as const };
function show(prompt: string, metadata: PublicQuestion["metadata"] = pronoun, choice = false) {
  const question: PublicQuestion = choice ? { id: "q", type: "multiple-choice", prompt, metadata, options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }] } : { id: "q", type: "text-input", prompt, metadata };
  const { container } = render(<><QuestionPrompt question={question} /><QuestionControls question={question} position={3} answer="" onChange={vi.fn()} promptId="question-prompt" /></>);
  return { container, visual: container.querySelector('[aria-hidden="true"]') ?? container.querySelector("#question-prompt"), input: screen.queryByRole("textbox") };
}
describe("question-prompt refinements", () => {
  it("shows only pronoun type/person while preserving the complete accessible question", () => {
    const original = "Scrivi il pronome diretto atono per «lui».";
    const { visual, input } = show(original);
    expect(visual?.textContent).toBe("diretto atonolui");
    expect(visual?.querySelectorAll("strong")).toHaveLength(2);
    expect(input).toHaveAccessibleName("La tua risposta alla domanda 3");
    expect(input).toHaveAccessibleDescription(original);
  });
  it.each([
    "Luca ha bisogno di aiuto. Il professore ___ ascolta con attenzione.",
    "È l'amica di Luca: ___ ascolta, perché c’è fiducia!",
    "«Luca» è qui: ___ ascolti?",
  ])("removes only the exact pronoun completion instruction and preserves context: %s", (sentence) => {
    const original = `Completa la frase: ${sentence}`;
    const { visual, input } = show(original);
    // Quoted beginnings are deliberately outside the recognized capitalized-sentence template.
    expect(visual?.textContent).toBe(sentence.startsWith("«") ? original : sentence);
    expect(input).toHaveAccessibleDescription(original);
  });
  it.each([
    "Completa la frase:___ ascolta.",
    "Completa la frase:  Luca ___ ascolta.",
    "Completa la frase: è parte del testo, ___ indica il titolo.",
    "La dicitura «Completa la frase:» è un'istruzione. ___",
    "Completa la frase: Luca ascolta.",
    "Completa la frase: Luca ____ ascolta.",
    "Completa la frase: Luca ___ e ___ ascolta.",
    "Completa la frase: Completa la frase: Luca ___ ascolta.",
  ])("falls back for ambiguous/nonmatching completion content: %s", (prompt) => {
    expect(show(prompt).visual?.textContent).toBe(prompt);
  });
  it("shows authoritative conjugation metadata and extracts/capitalizes the known fixture sentence", () => {
    const prompt = "Completa con andare al presente: voi ___ a casa. (Esercizio 11)";
    const { visual, input } = show(prompt, conjugation);
    expect(visual?.querySelector("dl")?.textContent).toBe("VerboandareTempopresentePersonavoi");
    expect(visual?.querySelector("p")?.textContent).toBe("Voi ___ a casa.");
    expect(input).toHaveAccessibleDescription(prompt);
  });
  it.each([
    "voi ___ all’università, perché è già tardi!",
    "Voi ___ a casa. (Con l'amica di Èlia)",
    "voi ___ al mare. (Esercizio 11)",
    "voi ___ a casa. (Esercizio speciale)",
  ])("preserves meaningful context and arbitrary parentheses: %s", (context) => {
    const prompt = `Completa con andare al presente: ${context}`;
    const { visual, input } = show(prompt, conjugation);
    expect(visual?.querySelector("p")?.textContent).toBe(context.charAt(0).toLocaleUpperCase("it-IT") + context.slice(1));
    expect(input).toHaveAccessibleDescription(prompt);
  });
  it.each(["Andare al presente: voi", "Andare al presente: voi.", "Coniuga 'andare' al presente: voi"]) ("does not fabricate context for a recognized context-free template: %s", (prompt) => {
    const { visual, input } = show(prompt, conjugation);
    expect(visual?.querySelector("dl")).not.toBeNull();
    expect(visual?.querySelector("p")).toBeNull();
    expect(input).toHaveAccessibleDescription(prompt);
  });
  it.each([
    "Coniuga andare al presente per voi, pensando al viaggio.",
    "Completa con essere al presente: voi ___ a casa. (Esercizio 11)",
    "Completa con andare al presente: noi ___ a casa. (Esercizio 11)",
    "Completa con andare al presente: voi andate a casa.",
    "Completa con andare al presente: voi ___ e ___ a casa.",
    "<script>andare</script> ___ (non cancellare)",
  ])("retains full unfamiliar/mismatched context alongside metadata: %s", (prompt) => {
    const { visual, container, input } = show(prompt, conjugation);
    expect(input).toHaveAccessibleDescription(`Verbo: andare. Tempo: presente. Persona: voi. ${prompt}`);
    expect(visual?.querySelector("dl")).not.toBeNull();
    expect(visual?.querySelector("p")?.textContent).toBe(prompt);
    expect(container.querySelector("script")).toBeNull();
  });
  it.each([
    ["Completa la frase: Luca ___ ascolta.", { category: "articoli" }],
    ["Completa con andare al presente: voi ___ a casa.", { verb: "andare", tense: "presente" }],
    ["Scrivi il pronome diretto atono per «lui».", { category: "indirect-stressed", pronounVariant: "lui" as const }],
  ])("keeps unrelated/incomplete metadata formats unchanged: %s", (prompt, metadata) => {
    const { visual, container } = show(prompt, metadata);
    expect(visual?.textContent).toBe(prompt);
    expect(container.querySelector("dl,strong")).toBeNull();
  });
  it.each([
    ["Completa la frase: Luca ___ ascolta.", pronoun],
    ["Scrivi il pronome diretto atono per «lui».", pronoun],
    ["Completa con andare al presente: voi ___ a casa. (Esercizio 11)", conjugation],
  ])("leaves multiple-choice prompts/controls unchanged: %s", (prompt, metadata) => {
    const { visual, container } = show(prompt, metadata, true);
    expect(visual?.textContent).toBe(prompt);
    expect(container.querySelector("dl,strong")).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("group")).toHaveAccessibleDescription(prompt);
  });
});
