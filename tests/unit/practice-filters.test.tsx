import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Practice } from "@/components/practice";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import type { AttemptFilters, PracticeSubject } from "@/lib/attempts/public-attempt";
import type { QuestionMetadata } from "@/lib/quiz/metadata";
import { conjugationQuiz, expandedPool, pronounQuiz } from "@/tests/fixtures/import-schema";
import pronounsEdition from "@/tests/fixtures/database/pronouns-1.json";
import articlesEdition from "@/tests/fixtures/database/articles-1.json";
import edition from "@/tests/fixtures/database/edition-1.json";
import { resultsAttempt, resultsResponse } from "@/tests/fixtures/results";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllGlobals());
const fromQuestions = (questions: { metadata?: QuestionMetadata }[]) => {
  const result = getPracticeFilters(questions.map((q) => q.metadata ?? {}));
  return { ...result, subject: result.subjects.length === 1 ? result.subjects[0] : null };
};
const setup = fromQuestions(edition.questions as { metadata: QuestionMetadata }[]);
const configuration = (subject: PracticeSubject, values: Record<string, string>) => subject.selections.find((candidate) => subject.controls.every(({ key }) => (candidate.values[key] ?? "") === (values[key] ?? "")));

describe("category-aware practice", () => {
  it("fixes preparation to the edition category without any Argomento or all-category selector", () => {
    render(<Practice editionId="edition" {...setup} />);
    expect(screen.queryByLabelText("Argomento")).not.toBeInTheDocument();
    expect(screen.queryByText("Scegli un argomento")).not.toBeInTheDocument();
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
  });

  it("shows only conjugation controls, unrestricted defaults and six questions", async () => {
    render(<Practice editionId="edition" {...fromQuestions(expandedPool(conjugationQuiz(), 3).questions)} />);
    expect(screen.queryByLabelText("Argomento")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Verbo")).toHaveValue("");
    expect(screen.getByLabelText("Tempo verbale")).toHaveValue("");
    for (const label of ["Persona", "Variante", "Tipo", "Forma"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Il test contiene 6 domande.");
    expect(screen.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
  });

  it("shows Tipo/Forma for pronouns and maps 32/16/16/8 questions to the existing IDs", async () => {
    const questions = expandedPool(pronounQuiz(), 3).questions;
    const preparation = fromQuestions(questions);
    const subject = preparation.subjects[0];
    render(<Practice editionId="edition" {...preparation} />);
    expect(screen.getByLabelText("Tipo")).toHaveValue("");
    expect(screen.getByLabelText("Forma")).toHaveValue("");
    for (const label of ["Verbo", "Tempo verbale", "Persona", "Variante"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    for (const [type, form, categories, count] of [
      ["", "", ["direct-unstressed", "direct-stressed", "indirect-unstressed", "indirect-stressed"], 32],
      ["direct", "", ["direct-unstressed", "direct-stressed"], 16],
      ["", "unstressed", ["direct-unstressed", "indirect-unstressed"], 16],
      ["indirect", "stressed", ["indirect-stressed"], 8],
    ] as const) {
      const selected = configuration(subject, { type, form })!;
      expect(selected.filters.category).toEqual(categories);
      expect(selected.count).toBe(count);
      expect(selectAttemptQuestions(questions, selected.filters, { shuffleQuestions: true, shuffleOptions: true })).toHaveLength(count);
      fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: type } });
      fireEvent.change(screen.getByLabelText("Forma"), { target: { value: form } });
      expect(screen.getAllByRole("status")[0]).toHaveTextContent(`Il test contiene ${count} domande.`);
    }
  });

  it("keeps a single available pronoun category fixed and selects all eight variants", async () => {
    render(<Practice editionId="edition" {...fromQuestions(pronounsEdition.questions.filter((q) => q.metadata.category === "direct-unstressed") as { metadata: QuestionMetadata }[])} />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText("Diretti")).toBeInTheDocument();
    expect(screen.getByText("Atoni")).toBeInTheDocument();
    expect(screen.queryByText("Indiretti", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText("Tonici", { exact: true })).not.toBeInTheDocument();
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("8 domande");
  });

  it("article preparation has a direct start; navigating to another edition resets incompatible controls", async () => {
    const { rerender } = render(<Practice key="verbs" editionId="edition" {...setup} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Verbo"), "andare");
    rerender(<Practice key="articles" editionId="articles" {...fromQuestions(articlesEdition.questions)} />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("2 domande");
    expect(screen.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
    rerender(<Practice key="verbs" editionId="edition" {...setup} />);
    expect(screen.getByLabelText("Verbo")).toHaveValue("");
  });

  it("uses actual generic categories, without guessing from titles or inventing metadata", () => {
    const data = getPracticeFilters([{ category: "preposizioni" }, {}]);
    expect(data.subjects.map((subject) => subject.label)).toEqual(["preposizioni", "Altri esercizi"]);
    expect(data.subjects.every((subject) => subject.controls.length === 0)).toBe(true);
    expect(data.subjects.map((subject) => subject.selections[0].count)).toEqual([1, 1]);
  });

  it("blocks empty/partial groups and disables absent combinations", async () => {
    const incomplete = conjugationQuiz().questions.slice(1);
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const { rerender } = render(<Practice editionId="edition" {...fromQuestions(incomplete)} />);
    expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Cambia verbo o tempo");
    rerender(<Practice editionId="edition" subject={null} />);
    expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
    expect(fetcher).not.toHaveBeenCalled();
    expect(fromQuestions(pronounQuiz().questions.slice(1, 8)).subjects[0].selections).toEqual([]);
    const sparse = fromQuestions([...conjugationQuiz().questions, ...conjugationQuiz(["essere"]).questions.map((q) => ({ ...q, metadata: { ...q.metadata!, tense: "presente" } }))]);
    expect(configuration(sparse.subjects[0], { verb: "andare", tense: "presente" })).toBeUndefined();
    expect(configuration(sparse.subjects[0], { verb: "essere", tense: "presente" })?.count).toBe(6);
  });

  it("independently rejects filters from unrelated families on homogeneous editions", () => {
    const questions = edition.questions as unknown as Parameters<typeof selectAttemptQuestions>[0];
    for (const filters of [{ family: ["pronouns"] }, { family: ["conjugation"], person: ["io"] }, { family: ["grammar"], category: ["articoli"] }] as AttemptFilters[]) {
      expect(() => selectAttemptQuestions(questions, filters, { shuffleQuestions: true, shuffleOptions: true })).toThrow();
    }
    expect(selectAttemptQuestions(questions, { family: ["conjugation"] }, { shuffleQuestions: true, shuffleOptions: true })).toHaveLength(6);
  });

  it("retries a fresh attempt with the original applicable family and filters", async () => {
    const original = { ...resultsAttempt, filters: { family: ["conjugation"] as ["conjugation"], verb: ["andare"], tense: ["presente"] } };
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(original), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(resultsResponse)))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...original, envelope: "fresh" }), { status: 201 }));
    vi.stubGlobal("fetch", fetcher);
    render(<Practice editionId="edition" {...setup} />);
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Verbo"), "andare");
    await user.selectOptions(screen.getByLabelText("Tempo verbale"), "presente");
    await user.click(screen.getByRole("button", { name: "Inizia il test" }));
    await user.click(screen.getByRole("radio", { name: "gli" }));
    await user.click(screen.getByRole("button", { name: "Successiva" }));
    await user.type(screen.getByLabelText("La tua risposta"), "sono andata");
    await user.click(screen.getByRole("button", { name: "Rivedi le risposte" }));
    await user.click(screen.getByRole("button", { name: "Conferma e invia il test" }));
    await user.click(await screen.findByRole("button", { name: "Riprova" }));
    expect(JSON.parse(fetcher.mock.calls[0][1].body).filters).toEqual(original.filters);
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ editionId: original.edition.id, filters: original.filters, previousEnvelope: original.envelope });
  });
});
