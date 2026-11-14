import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StudyExercise } from "@/components/conjugation-study";
import { compactStudyForms, presentStudyForms, studyAnswerStatus, studyTables } from "@/lib/study/conjugations";
import { studyQuestions } from "@/tests/fixtures/conjugation-study";

const source = studyQuestions();
const tables = studyTables(source.questions, ["presente", "passato prossimo", "gerundio", "participio passato", "imperativo"], source.keys);

describe("conjugation study models", () => {
  it("keeps six-person, single-form and both four-person paradigms in grammatical order", () => {
    expect(tables.map(table => table.slots.length)).toEqual([6, 6, 1, 1, 4, 4]);
    expect(tables[0].slots.map(slot => slot.person)).toEqual(["io", "tu", "lui/lei", "noi", "voi", "loro"]);
    expect(tables[2].slots[0].person).toBeNull();
    for (const table of tables.slice(4)) expect(table.slots.map(slot => slot.person)).toEqual(["tu", "Lei", "noi", "voi"]);
    expect(tables.slice(4).map(table => table.polarity)).toEqual(["affirmative", "negative"]);
  });
  it("unions all candidate answers without arbitrarily taking the first question", () => {
    const repeated = { ...source.questions[0], question_id: "duplicate" };
    const result = studyTables([...source.questions, repeated], ["presente"], new Map([...source.keys, ["duplicate", ["vado", "alternativa"]]]));
    expect(result[0].slots[0].acceptedAnswers).toEqual(["vado", "alternativa"]);
  });
  it("does not fabricate incomplete blocks", () => {
    expect(studyTables(source.questions.filter(q => q.metadata.person !== "loro"), ["presente"])).toEqual([]);
  });
  it.each(["", "  ", "\n\t\u00a0\ufeff"])("reveals normalized blank neutrally: %j", value => expect(studyAnswerStatus(value, ["vado"])).toBe("empty"));
  it.each([" SONO   ANDATA ", "sono andato"])("accepts every stored gender variant with shared normalization: %s", value => expect(studyAnswerStatus(value, ["sono andato", "sono andata"])).toBe("correct"));
  it("preserves meaningful accents/apostrophes and canonical Unicode", () => {
    expect(studyAnswerStatus("e", ["è"])).toBe("incorrect");
    expect(studyAnswerStatus("di’", ["di'"])).toBe("incorrect");
    expect(studyAnswerStatus("e\u0300", ["è"])).toBe("correct");
  });
  it.each([0, 3])("classifies only paired essere forms for singular/plural person %i", index => {
    const slot = tables[1].slots[index];
    const forms = presentStudyForms("andare", "passato prossimo", slot);
    expect(forms.masculine).toEqual([slot.acceptedAnswers[0]]); expect(forms.feminine).toEqual([slot.acceptedAnswers[1]]); expect(forms.other).toEqual([]);
  });
  it("retains auxiliary alternatives and unpaired/unknown strings without inventing labels", () => {
    const answers = ["sia cambiato", "sia cambiata", "abbia cambiato", "alternativa non classificata", "sia rimasto"];
    const forms = presentStudyForms("cambiare", "congiuntivo passato", { person: "io", acceptedAnswers: answers });
    expect(forms.other).toEqual(answers.slice(2));
    expect([...forms.masculine, ...forms.feminine, ...forms.other].sort()).toEqual([...answers].sort());
  });
  it("requires the correct reflexive clitic and a real published gender partner", () => {
    const slot = { person: "io", acceptedAnswers: ["mi sono alzato", "mi sono alzata", "ti sono alzato", "ti sono alzata"] };
    expect(presentStudyForms("alzarsi", "passato prossimo", slot)).toEqual({ masculine: ["mi sono alzato"], feminine: ["mi sono alzata"], other: ["ti sono alzato", "ti sono alzata"], rare: [] });
  });
  it("never gender-classifies simple tenses or the dictionary participle", () => {
    expect(presentStudyForms("andare", "participio passato", { person: null, acceptedAnswers: ["andato"] }).masculine).toEqual([]);
    expect(presentStudyForms("essere", "presente", { person: "io", acceptedAnswers: ["sono"] }).other).toEqual(["sono"]);
  });
  const applause = studyQuestions(["applaudire"], ["presente", "congiuntivo presente"]);
  it("prefers contemporary forms in exactly the eight flagged applaudire slots, preserving rare answers", () => {
    const all = studyTables(applause.questions, ["presente", "congiuntivo presente"], applause.keys).flatMap(table => table.slots.map(slot => ({ table, slot })));
    let flagged = 0;
    for (const { table, slot } of all) {
      const forms = presentStudyForms("applaudire", table.tense, slot);
      expect([...forms.other, ...forms.rare].sort()).toEqual([...slot.acceptedAnswers].sort());
      if (forms.rare.length) { flagged++; expect(forms.other).toHaveLength(1); expect(studyAnswerStatus(forms.rare[0], slot.acceptedAnswers)).toBe("correct"); }
    }
    expect(flagged).toBe(8);
  });
});

describe("compact study presentation", () => {
  it.each([
    ["andare", "passato prossimo", "io", ["sono andato", "sono andata"], ["sono andato/a"]],
    ["andare", "passato prossimo", "noi", ["siamo andate", "siamo andati"], ["siamo andati/e"]],
    ["partire", "trapassato prossimo", "lui/lei", ["era partito", "era partita"], ["era partito/a"]],
    ["alzarsi", "passato prossimo", "io", ["mi sono alzato", "mi sono alzata"], ["mi sono alzato/a"]],
    ["cambiare", "congiuntivo passato", "io", ["sia cambiato", "sia cambiata", "abbia cambiato"], ["sia cambiato/a", "abbia cambiato"]],
    ["andare", "passato prossimo", "io", ["sono andato", "sono partita"], ["sono andato", "sono partita"]],
    ["andare", "passato prossimo", "io", ["sono andato", "sei andata"], ["sono andato", "sei andata"]],
    ["andare", "participio passato", null, ["andato", "andata"], ["andato", "andata"]],
  ] as const)("abbreviates only reliable gender pairs: %s / %s / %s", (verb, tense, person, answers, expected) => {
    const slot = { person, acceptedAnswers: [...answers] }; const before = [...slot.acceptedAnswers];
    expect(compactStudyForms(verb, tense, slot).primary).toEqual(expected);
    expect(slot.acceptedAnswers).toEqual(before);
    for (const answer of answers) expect(studyAnswerStatus(answer, slot.acceptedAnswers)).toBe("correct");
  });
  it("does not accept the display abbreviation as a new answer", () => {
    expect(studyAnswerStatus("sono andato/a", ["sono andato", "sono andata"])).toBe("incorrect");
  });
  it("removes all inputs on neutral reveal without grading labels or colored row backgrounds", async () => {
    const user = userEvent.setup(); render(<StudyExercise verb="andare" table={tables[0]} />);
    await user.type(screen.getByLabelText("io"), "   ");
    await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getByText("vado", { exact: true })).toHaveClass("text-black");
    expect(screen.queryByText(/^(Corretto|Non corretto|Non risposta):?$/)).not.toBeInTheDocument();
    expect(document.querySelector(".text-green-800,.text-red-800,svg")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Riprova" })).toHaveFocus();
    expect(screen.queryByText(/%|punteggio|non risposte/i)).not.toBeInTheDocument();
  });
  it("renders inline results and mistakes, keeps correction independent, and restores editable focus on retry", async () => {
    const user = userEvent.setup(); render(<><StudyExercise verb="andare" table={tables[0]} /><StudyExercise verb="andare" table={tables[1]} /></>);
    const regions = document.querySelectorAll("section"); const first = within(regions[0]), second = within(regions[1]);
    await user.type(first.getByLabelText("io"), " VADO "); await user.type(first.getByLabelText("tu"), "errata");
    await user.type(second.getByLabelText("io"), "sono andata");
    await user.click(first.getByRole("button", { name: "Verifica e mostra le risposte" }));
    expect(first.getByText("vado", { exact: true })).toHaveClass("text-green-800");
    expect(first.getByText("vai", { exact: true })).toHaveClass("text-black");
    expect(first.getByText("(errata)", { exact: true })).toHaveClass("text-red-800");
    expect(first.getByText("andiamo", { exact: true })).toHaveClass("text-black");
    expect(first.getByText("Non corretto:")).toHaveClass("sr-only");
    expect(second.queryByText("sono andato/a")).not.toBeInTheDocument();
    await user.click(first.getByRole("button", { name: "Riprova" }));
    expect(first.getByLabelText("io")).toHaveValue(""); expect(first.getByLabelText("io")).toHaveFocus();
    expect(second.getByLabelText("io")).toHaveValue("sono andata");
    await user.click(second.getByRole("button", { name: "Verifica e mostra le risposte" }));
    expect(second.getByText("sono andato/a", { exact: true })).toHaveClass("text-green-800");
    expect(second.getByText("sei andato/a", { exact: true })).toHaveClass("text-black");
    expect(second.queryByText("Maschile")).not.toBeInTheDocument();
  });
  it.each(["", "sono andata", "errata"])("uses the same compact gender text for empty/correct/incorrect: %j", async value => {
    const user = userEvent.setup(); render(<StudyExercise verb="andare" table={tables[1]} />);
    if (value) await user.type(screen.getByLabelText("io"), value);
    await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
    expect(screen.getByText("sono andato/a", { exact: true })).toHaveClass(value === "sono andata" ? "text-green-800" : "text-black");
    expect(screen.queryByText("(errata)")).toBe(value === "errata" ? screen.getByText("(errata)") : null);
  });
  it("moves Enter through all editable paradigms and table boundaries, then focuses verification", async () => {
    const user = userEvent.setup(); render(<div data-study-area>{tables.map((table, i) => <StudyExercise key={i} verb="andare" table={table} />)}</div>);
    const inputs = screen.getAllByRole("textbox"); expect(inputs).toHaveLength(22);
    await user.click(inputs[0]);
    for (let index = 0; index < inputs.length; index++) {
      expect(inputs[index]).toHaveFocus(); await user.keyboard("{Enter}");
      expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
    }
    expect(screen.getAllByRole("button", { name: "Verifica e mostra le risposte" }).at(-1)).toHaveFocus();
    expect(screen.getAllByRole("textbox")).toHaveLength(22);
  });
  it("skips revealed tables while following visual input order", async () => {
    const user = userEvent.setup(); render(<div data-study-area>{tables.slice(0, 3).map((table, i) => <StudyExercise key={i} verb="andare" table={table} />)}</div>);
    await user.click(screen.getAllByRole("button", { name: "Verifica e mostra le risposte" })[1]);
    const inputs = screen.getAllByRole("textbox"); await user.click(inputs[5]); await user.keyboard("{Enter}");
    expect(inputs[6]).toHaveFocus(); expect(inputs[6]).toHaveAccessibleName("Forma unica");
  });
  it("does not invoke persistence or attempt APIs during correction/reset", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    try {
      const user = userEvent.setup(); render(<StudyExercise verb="andare" table={tables[2]} />);
      await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
      await user.click(screen.getByRole("button", { name: "Riprova" })); expect(fetchMock).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});
