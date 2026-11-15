import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";
import { QuestionPrompt } from "@/components/question-prompt";
import { QuestionControls } from "@/components/question-controls";
import { AdminPreviewQuestion } from "@/components/admin-preview-question";
import { Corrections } from "@/components/corrections";
import { scoreQuiz } from "@/lib/quiz/scoring";
import { splitQuestionData, validateQuizJson } from "@/lib/validation/import-schema";
import { promptPresentationQuiz } from "@/tests/fixtures/prompt-presentation";

const data = promptPresentationQuiz();
describe("prompt presentation", () => {
  it.each([
    "Il responsabile telefonerà ___ sei mesi.",
    "Parliamo di Roma.\n→ ___ parliamo.",
    "Leggi Nota: come parola nel testo.",
    "Frase. Nota: indizio in linea.",
    "Frase.\nIndizio: l’amica è qui.",
    "Frase.\nnota: minuscola.",
    "Frase.\n Nota: spazio prima.",
    "Frase.\nNota:manca lo spazio.",
    "Frase.\nNota:",
    "Frase.\nNota: ",
    "Frase.\nNota: \n  ",
    "\nNota: manca la frase.",
  ])("preserves unmarked, legacy or malformed text verbatim: %s", prompt => {
    expect(splitQuestionPrompt(prompt)).toEqual({ main: prompt, note: null });
  });
  it("preserves every main and note character, including Italian accents, apostrophes and newlines", () => {
    const main = "È l’amica di Èlia.\n→ ___ parliamo!";
    const note = "L’accento è significativo: perché?\nUn’altra riga.  ";
    expect(splitQuestionPrompt(`${main}\nNota: ${note}`)).toEqual({ main, note });
  });
  it("uses the final exact marker predictably without deleting earlier text", () => {
    expect(splitQuestionPrompt("Frase.\nNota: prima.\nNota: finale.")).toEqual({ main: "Frase.\nNota: prima.", note: "finale." });
  });
  it.each(data.questions.slice(0, 3))("renders separated safe text with accessible controls: $id", question => {
    const q = splitQuestionData(question).publicQuestion;
    const { main, note } = splitQuestionPrompt(q.prompt);
    const { container } = render(<><QuestionPrompt question={q} /><QuestionControls question={q} position={1} promptId="question-prompt" answer="" onChange={vi.fn()} /></>);
    const paragraphs = container.querySelectorAll("#question-prompt > p");
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0].textContent).toBe(main);
    expect(paragraphs[0]).toHaveClass("text-xl", "whitespace-pre-wrap");
    expect(paragraphs[1].textContent).toBe(`Nota: ${note}`);
    expect(paragraphs[1]).toHaveClass("text-base", "text-stone-600", "mt-3", "whitespace-pre-wrap");
    const control = screen.getByRole(q.type === "multiple-choice" ? "group" : "textbox");
    expect(control).toHaveAccessibleDescription(`${main} Nota: ${note}`);
    if (q.type === "multiple-choice") {
      expect(control).toHaveAccessibleName("Scegli una sola risposta.");
      expect(screen.getByText("Scegli una sola risposta.")).toHaveClass("sr-only");
      expect(screen.getAllByRole("radio").map(r => r.getAttribute("value"))).toEqual(["fra", "da"]);
    } else expect(control).toHaveAccessibleName("La tua risposta alla domanda 1");
  });
  it("escapes HTML-like main text and notes as literal text", () => {
    const prompt = '<script>alert(1)</script>\nNota: <img src=x onerror=alert(2)>';
    const markup = renderToStaticMarkup(<QuestionPrompt question={{ id: "safe", type: "text-input", prompt }} />);
    const { container } = render(<QuestionPrompt question={{ id: "safe", type: "text-input", prompt }} />);
    expect(container.textContent).toBe('<script>alert(1)</script>\nNota: <img src=x onerror=alert(2)>');
    expect(container.querySelector("script,img")).toBeNull();
    expect(markup).toContain("&lt;script&gt;");
    expect(markup).toContain("&lt;img");
  });
  it("shares admin presentation with unique accessible descriptions across multiple previews", () => {
    render(<>{data.questions.slice(0, 2).map((q, i) => <AdminPreviewQuestion key={q.id} position={i + 1} question={splitQuestionData(q).publicQuestion} />)}</>);
    expect(screen.getByRole("heading", { name: `1. ${splitQuestionPrompt(data.questions[0].prompt).main}` })).toBeInTheDocument();
    const controls = [screen.getByRole("group"), screen.getByRole("textbox")];
    expect(new Set(controls.map(c => c.getAttribute("aria-describedby"))).size).toBe(2);
    controls.forEach((c, i) => expect(c).toHaveAccessibleDescription(`${i + 1}. ${splitQuestionPrompt(data.questions[i].prompt).main} Nota: ${splitQuestionPrompt(data.questions[i].prompt).note}`));
  });
  it("preserves specialized pronoun/conjugation presentation and announces the note once", () => {
    const prompt = "Coniuga 'andare' al presente: voi\nNota: Considera il soggetto.";
    const { container } = render(<><QuestionPrompt question={{ id: "conj", type: "text-input", prompt, metadata: { verb: "andare", tense: "presente", person: "voi" } }} /></>);
    expect(container.querySelectorAll("dl dd")).toHaveLength(3);
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toContain("Nota: Considera il soggetto.");
    expect(container.querySelector("#question-prompt")?.textContent).toBe(prompt);
  });
  it("does not change import bytes, protected keys, normalization or deterministic grading", () => {
    const original = JSON.stringify(data);
    expect(validateQuizJson(original, { mode: "publish" }).success).toBe(true);
    const keys = data.questions.map(q => splitQuestionData(q).protectedAnswer);
    const answers = data.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? q.correctOptionId : `  ${q.acceptedAnswers[0].toLocaleUpperCase("it-IT")}  ` }));
    const before = scoreQuiz(keys, answers);
    data.questions.forEach(q => splitQuestionPrompt(q.prompt));
    expect(scoreQuiz(keys, answers)).toEqual(before);
    expect(before).toMatchObject({ total: 5, correct: 5, percentage: 100 });
    expect(JSON.stringify(data)).toBe(original);
  });
  it("retains complete original prompts and correction values in historical read-only rendering", () => {
    const q = data.questions[0];
    const { container } = render(<Corrections questions={[splitQuestionData(q).publicQuestion]} result={{ total: 1, correct: 1, attempted: 1, percentage: 100, items: [{ questionId: q.id, type: q.type, answer: "fra", correctAnswers: ["fra"], correct: true, explanation: q.explanation }] }} />);
    const sentence = container.querySelector("li p");
    expect(sentence?.textContent).toBe("Il responsabile telefonerà fra sei mesi.");
    expect(sentence).toHaveClass("whitespace-pre-wrap", "text-lg");
    expect(screen.getByText(/^Nota:/)).toHaveClass("text-sm", "text-stone-600");
    expect(screen.getByText(q.explanation!)).not.toBeVisible();
    expect(screen.getAllByText("fra")).toHaveLength(1);
    expect(q.prompt).toContain("___");
  });
});
