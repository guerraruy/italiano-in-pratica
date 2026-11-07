import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { practiceConfiguration, practiceDefaults } from "@/lib/catalog/practice-configuration";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { Practice } from "@/components/practice";
import { QuestionPrompt } from "@/components/question-prompt";
import { validateQuizJson } from "@/lib/validation/import-schema";

const data = multiConjugationQuiz();
const subject = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings).subjects[0];
it.each([[1, 1, 6], [2, 1, 12], [1, 2, 12], [2, 2, 24], [3, 2, 36], [5, 3, 90]])("selects %i verbs × %i tenses as %i unique personal slots", (v, t, count) => {
  const selection = { verb: data.filters[0].values.slice(0, v), tense: data.filters[1].values.slice(0, t) };
  const config = practiceConfiguration(subject, selection)!;
  expect(config.count).toBe(count);
  const picked = selectAttemptQuestions(data.questions, config.filters, data.edition.settings, { random: () => 0 });
  expect(picked).toHaveLength(count);
  for (const verb of selection.verb) for (const tense of selection.tense) {
    expect(picked.filter(q => q.metadata!.verb === verb && q.metadata!.tense === tense).map(q => q.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
  }
  expect(new Set(picked.map(q => q.id)).size).toBe(count);
  const retry = selectAttemptQuestions(data.questions, config.filters, data.edition.settings, { random: () => 0, previousQuestionIds: picked.map(q => q.id) });
  expect(retry.map(q => q.id)).not.toEqual(picked.map(q => q.id));
  const resampled = selectAttemptQuestions(data.questions, config.filters, data.edition.settings, { random: () => 0.99 });
  expect(new Set(resampled.map(q => q.id))).not.toEqual(new Set(picked.map(q => q.id)));
});
it("rejects missing Cartesian pairs, missing people, forged/duplicate and empty values in preview and trusted selection", () => {
  for (const questions of [data.questions.filter(q => !(q.metadata!.verb === "andare" && q.metadata!.tense === "imperfetto")),
    data.questions.filter(q => !(q.metadata!.verb === "andare" && q.metadata!.tense === "imperfetto" && q.metadata!.person === "loro"))]) {
    const sparse = getPracticeFilters(questions.map(q => q.metadata!), data.edition.settings).subjects[0];
    const selection = { verb: ["andare", "essere"], tense: ["presente", "imperfetto"] };
    expect(practiceConfiguration(sparse, selection)).toBeUndefined();
    expect(() => selectAttemptQuestions(questions, selection, data.edition.settings)).toThrow();
    expect(validateQuizJson(JSON.stringify({ ...data, questions }), { mode: "draft" })).toMatchObject({ success: true, warnings: expect.any(Array) });
    expect(validateQuizJson(JSON.stringify({ ...data, questions }), { mode: "publish" }).success).toBe(false);
  }
  for (const selection of [{ verb: [], tense: ["presente"] }, { verb: ["andare"], tense: [] }, { verb: ["forged"], tense: ["presente"] }]) {
    expect(practiceConfiguration(subject, selection)).toBeUndefined();
    expect(() => selectAttemptQuestions(data.questions, selection, data.edition.settings)).toThrow();
  }
  expect(practiceConfiguration(subject, { verb: ["andare", "andare"], tense: ["presente"] })).toBeUndefined();
  expect(practiceConfiguration(subject, practiceDefaults(subject))?.count).toBe(90);
});
it("uses compact keyboard disclosures, checkboxes, live summaries and prevents empty starts", async () => {
  const user = userEvent.setup();
  render(<Practice editionId="synthetic" subject={subject} />);
  expect(screen.queryByText(/Hai due ore|Non serve un account/)).not.toBeInTheDocument();
  const verb = screen.getByLabelText("Verbo");
  verb.focus(); await user.keyboard("{Enter}");
  expect(screen.getByRole("searchbox")).toHaveFocus();
  await user.click(screen.getAllByRole("button", { name: "Deseleziona tutti" })[0]);
  await user.click(screen.getByRole("button", { name: "Conferma selezione (0)" }));
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Seleziona almeno un verbo e un tempo");
  await user.click(verb);
  const checkbox = screen.getByRole("checkbox", { name: "andare" }); checkbox.focus(); await user.keyboard(" ");
  expect(checkbox).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Conferma selezione (1)" }));
  expect(verb).toHaveTextContent("1 verbo selezionato su 5");
  expect(screen.getByText("Il test contiene 18 domande.")).toHaveAttribute("role", "status");
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
});
it("renders three soft metadata boxes without changing the original accessible prompt", () => {
  const { container } = render(<QuestionPrompt question={data.questions[0]} />);
  const boxes = container.querySelectorAll("dl > div"); expect(boxes).toHaveLength(3);
  for (const box of boxes) expect(box).toHaveClass("bg-primary-soft", "rounded-lg", "px-4", "py-3");
  expect(container.querySelector("#question-prompt")).toHaveTextContent(data.questions[0].prompt);
});
