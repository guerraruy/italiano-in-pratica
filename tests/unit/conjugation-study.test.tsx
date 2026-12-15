import { render, screen, within, waitFor, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StudySession, ConjugationStudy } from "@/components/conjugation-study";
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
  it("verifies every paradigm once, accepts alternatives, counts blanks and retries the whole session", async () => {
    const user = userEvent.setup(); const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    try {
      render(<StudySession groups={[{ verb: "andare", tables }]} />);
      const inputs = screen.getAllByRole("textbox"); expect(inputs).toHaveLength(22);
      await user.type(inputs[0], " VADO "); await user.type(inputs[1], "errata"); await user.type(inputs[6], "sono andata");
      await user.click(inputs[0]);
      for (let index = 0; index < inputs.length; index++) { expect(inputs[index]).toHaveFocus(); await user.keyboard("{Enter}"); }
      expect(screen.getByRole("button", { name: "Verifica e mostra le risposte" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
      expect(screen.queryAllByRole("textbox")).toHaveLength(0);
      const summary = within(screen.getByRole("status"));
      for (const [label, count] of [["Corrette:", 2], ["Errate:", 1], ["Vuote:", 19]] as const) {
        const hiddenLabel = summary.getByText(label, { exact: true });
        expect(hiddenLabel).toHaveClass("sr-only"); expect(hiddenLabel.parentElement).toHaveTextContent(`${label} ${count}`);
      }
      expect(summary.getByText("Totale: 22")).toBeInTheDocument();
      const results = screen.getAllByRole("table");
      expect(results.map(table => within(table).getAllByRole("rowheader").length)).toEqual([6, 6, 1, 1, 4, 4]);
      const present = within(screen.getByRole("table", { name: "andare · presente" }));
      expect(present.getByRole("columnheader", { name: "Forma corretta" })).toBeVisible();
      expect(present.getByRole("columnheader", { name: "La tua risposta" })).toBeVisible();
      expect(present.getAllByRole("rowheader").map(row => row.querySelector("strong")?.textContent))
        .toEqual(["vado", "vai", "va", "andiamo", "andate", "vanno"]);
      const cells = present.getAllByRole("cell");
      for (const [i, label] of ["Corretto", "Non corretto", "In bianco"].entries()) {
        expect(within(cells[i]).getByText(label)).toHaveClass("sr-only");
        expect(cells[i].querySelector("svg")).toHaveAttribute("aria-hidden", "true");
        expect(cells[i].querySelector("[data-status]")).toHaveAttribute("data-status", ["correct", "incorrect", "empty"][i]);
      }
      expect(new Set(cells.slice(0, 3).map(cell => cell.querySelector("path")?.getAttribute("d"))).size).toBe(3);
      expect(within(cells[1]).getByText("errata")).toBeVisible();
      expect(present.getByText("lui/lei")).toBeVisible();
      expect(screen.queryByText("VADO")).not.toBeInTheDocument();
      expect(screen.getByText("sono andato/a", { exact: true })).toBeVisible();
      expect(within(results[1]).getAllByRole("cell")[0]).toHaveTextContent("Corretto");
      expect(screen.getAllByRole("button")).toHaveLength(1);
      const retry = screen.getByRole("button", { name: "Riprova tutto" });
      expect(retry).toHaveFocus();
      await user.click(retry);
      expect(screen.getAllByRole("textbox")).toHaveLength(22);
      for (const input of screen.getAllByRole("textbox")) expect(input).toHaveValue("");
      expect(screen.getAllByRole("textbox")[0]).toHaveFocus();
      expect(screen.getByRole("status")).toBeEmptyDOMElement(); expect(fetchMock).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("counts the current table and shows only incorrect input, as plain text", async () => {
    const user = userEvent.setup();
    render(<StudySession groups={[{ verb: "andare", tables: [tables[0]] }]} />);
    const inputs = screen.getAllByRole("textbox");
    for (const [i, answer] of ["vado", "vai", "va", "anda", "<b>viete</b>", "   "].entries()) {
      fireEvent.change(inputs[i], { target: { value: answer } });
    }
    await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
    const block = within(screen.getByRole("region", { name: "presente" }));
    expect(block.getByText("Indicativo presente")).toBeVisible();
    for (const [label, count] of [["Corrette:", 3], ["Errate:", 2], ["Vuote:", 1]] as const) {
      expect(block.getByText(label).parentElement).toHaveTextContent(label + " " + count);
    }
    expect(block.getByText("anda")).toBeVisible();
    expect(block.getByText("<b>viete</b>")).toBeVisible();
    expect(block.getAllByText("In bianco")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: "Riprova tutto" })).toHaveFocus();
  });
});

describe("multi-verb study selection", () => {
  function setup() {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const fetchMock = vi.fn(async (url: string) => {
      const params = new URL(url, "http://localhost").searchParams; const verb = params.get("verb");
      if (!verb) return { ok: true, json: async () => ({ verbs: ["potere", "andare", "applaudire"], tenses: [], tables: [] }) };
      const tenses = verb === "potere" ? ["presente"] : ["presente", "gerundio", "imperativo", "passato prossimo"];
      const requested = params.getAll("tense"); const source = studyQuestions([verb], requested);
      return { ok: true, json: async () => ({ verbs: [], verb, tenses, tables: studyTables(source.questions, requested, source.keys) }) };
    });
    vi.stubGlobal("fetch", fetchMock); render(<ConjugationStudy />); return fetchMock;
  }
  it("keeps searched selections, previews real counts and missing combinations, preserves drafts and active answers", async () => {
    const user = userEvent.setup(); const fetchMock = setup();
    try {
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByRole("button", { name: "Inizia lo studio" })).toBeDisabled();
      await user.click(await within(dialog).findByLabelText("andare", { exact: true }));
      const search = within(dialog).getByLabelText("Cerca un verbo");
      await user.type(search, "POT"); await user.click(within(dialog).getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      await user.clear(search); expect(within(dialog).getByLabelText("andare", { exact: true })).toBeChecked();
      expect(within(dialog).getByLabelText("potere", { exact: true })).toBeChecked();
      expect(within(dialog).getByLabelText("applaudire", { exact: true })).not.toBeChecked();
      await user.click(await within(dialog).findByLabelText("presente", { exact: true }));
      await user.click(within(dialog).getByLabelText("gerundio", { exact: true }));
      await within(dialog).findByText("2 verbi · 2 tempi · 13 forme");
      expect(within(dialog).getByText("potere: non disponibili — gerundio.")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Inizia lo studio" }));
      expect(screen.getAllByRole("textbox")).toHaveLength(13);
      const first = screen.getAllByRole("textbox")[0]; await user.type(first, "vado");
      await user.click(screen.getByRole("button", { name: "Modifica selezione" }));
      await user.click(within(dialog).getByRole("button", { name: "Rimuovi potere" }));
      expect(screen.queryByRole("dialog", { name: "Cambiare la selezione?" })).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Annulla" }));
      expect(first).toHaveValue("vado"); expect(screen.getByRole("button", { name: "Modifica selezione" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Modifica selezione" }));
      expect(within(dialog).getByLabelText("potere", { exact: true })).toBeChecked();
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Inizia lo studio" })).toBeEnabled());
      await user.click(within(dialog).getByRole("button", { name: "Inizia lo studio" })); expect(first).toHaveValue("vado");
      await user.click(screen.getByRole("button", { name: "Modifica selezione" }));
      await user.click(within(dialog).getByRole("button", { name: "Rimuovi potere" }));
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Inizia lo studio" })).toBeEnabled());
      await user.click(within(dialog).getByRole("button", { name: "Inizia lo studio" }));
      const confirmation = screen.getByRole("dialog", { name: "Cambiare la selezione?" });
      expect(within(confirmation).getByRole("button", { name: "Annulla" })).toHaveFocus();
      await user.click(within(confirmation).getByRole("button", { name: "Annulla" }));
      expect(first).toHaveValue("vado");
      expect(within(dialog).getByRole("button", { name: "Inizia lo studio" })).toHaveFocus();
      await user.click(within(dialog).getByRole("button", { name: "Inizia lo studio" }));
      await user.click(within(confirmation).getByRole("button", { name: "Cambia selezione" }));
      expect(screen.getAllByRole("textbox")).toHaveLength(7); expect(screen.getAllByRole("textbox")[0]).toHaveValue("");
      expect(fetchMock.mock.calls.every(([url]) => url.startsWith("/api/studio/coniugazioni"))).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });
  it("selects and deselects only filtered verbs and keeps tenses when verbs change", async () => {
    const user = userEvent.setup(); setup();
    try {
      const dialog = await screen.findByRole("dialog"); const view = within(dialog);
      await user.click(await view.findByLabelText("andare", { exact: true }));
      await user.click(await view.findByLabelText("presente", { exact: true }));
      expect(view.getByRole("checkbox", { name: /^Tutti / })).toBePartiallyChecked();
      await user.type(view.getByLabelText("Cerca un verbo"), "appla");
      expect(view.getByRole("checkbox", { name: /^Risultati / })).not.toBeChecked();
      await user.click(view.getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      expect(view.getByRole("checkbox", { name: /^Risultati / })).toBeChecked();
      await user.click(view.getByRole("checkbox", { name: /^Risultati \(/ }));
      await user.clear(view.getByLabelText("Cerca un verbo"));
      expect(view.getByLabelText("andare", { exact: true })).toBeChecked(); expect(view.getByLabelText("presente", { exact: true })).toBeChecked();
      await user.click(view.getByRole("button", { name: "Solo selezionati" }));
      const selectedOnly = view.getByRole("button", { name: "Solo selezionati" });
      expect(selectedOnly).toHaveAttribute("aria-pressed", "true");
      expect(selectedOnly).toHaveTextContent("✓");
      expect(view.getAllByText("1 selezionato")).toHaveLength(2);
      expect(view.queryByLabelText("potere", { exact: true })).not.toBeInTheDocument();
      await user.type(view.getByLabelText("Cerca un verbo"), "POT");
      expect(view.getByText("Nessun verbo selezionato corrisponde alla ricerca.")).toBeInTheDocument();
      expect(view.getAllByText("1 selezionato")).toHaveLength(2);
      await user.click(selectedOnly);
      expect(selectedOnly).toHaveAttribute("aria-pressed", "false");
      expect(view.getByLabelText("potere", { exact: true })).not.toBeChecked();
      await user.click(view.getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      expect(view.getByText("2 selezionati")).toBeInTheDocument();
      await user.click(within(view.getByRole("group", { name: "Verbi" })).getByRole("button", { name: /^Deseleziona tutti$/ }));
      expect(view.getByText("0 selezionati")).toBeInTheDocument();
      await user.type(view.getByLabelText("Cerca un verbo"), "nessuno");
      expect(view.getByText("Nessun verbo trovato.")).toBeInTheDocument();
      await user.clear(view.getByLabelText("Cerca un verbo"));
      await user.click(view.getByLabelText("andare", { exact: true }));
      await user.click(view.getByRole("button", { name: "Rimuovi andare" }));
      await waitFor(() => expect(view.getByRole("button", { name: "Inizia lo studio" })).toBeDisabled());
    } finally { vi.unstubAllGlobals(); }
  });
  it("applies clean changes directly, ignores selection order, tracks cleared inputs and protects blank results", async () => {
    const user = userEvent.setup(); setup();
    try {
      const dialog = await screen.findByRole("dialog", { name: "Scegli verbi e tempi" }); const view = within(dialog);
      await user.click(await view.findByLabelText("andare", { exact: true }));
      await user.click(view.getByLabelText("applaudire", { exact: true }));
      await user.click(await view.findByLabelText("presente", { exact: true }));
      const apply = view.getByRole("button", { name: "Inizia lo studio" });
      await waitFor(() => expect(apply).toBeEnabled()); await user.click(apply);
      const edit = screen.getByRole("button", { name: "Modifica selezione" });
      let first = screen.getAllByRole("textbox")[0]; await user.type(first, "vado");
      await user.click(edit);
      await user.click(view.getByLabelText("andare", { exact: true }));
      await user.click(view.getByLabelText("andare", { exact: true }));
      await waitFor(() => expect(apply).toBeEnabled()); await user.click(apply);
      expect(first).toHaveValue("vado"); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.clear(first);
      await user.click(edit); await user.click(view.getByRole("button", { name: "Rimuovi applaudire" }));
      await waitFor(() => expect(apply).toBeEnabled()); await user.click(apply);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getAllByRole("textbox")).toHaveLength(6);
      await user.click(screen.getByRole("button", { name: "Verifica e mostra le risposte" }));
      await user.click(edit); await waitFor(() => expect(apply).toBeEnabled()); await user.click(apply);
      expect(screen.getByText("Totale: 6")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.click(edit); await user.click(view.getByLabelText("applaudire", { exact: true }));
      await waitFor(() => expect(apply).toBeEnabled()); await user.click(apply);
      const confirmation = screen.getByRole("dialog", { name: "Cambiare la selezione?" });
      await user.click(within(confirmation).getByRole("button", { name: "Annulla" }));
      expect(screen.getByText("Totale: 6")).toBeInTheDocument();
      await user.click(apply); await user.click(within(confirmation).getByRole("button", { name: "Cambia selezione" }));
      first = screen.getAllByRole("textbox")[0]; expect(first).toHaveValue("");
      expect(screen.getAllByRole("textbox")).toHaveLength(12);
    } finally { vi.unstubAllGlobals(); }
  });

  // Keep the full accessibility query. In jsdom, checking visibility for all
  // 306 textboxes can take several seconds beyond the React render itself.
  it("loads paged inventories completely and warns without truncating large selections", { timeout: 20_000 }, async () => {
    const user = userEvent.setup();
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const verbs = Array.from({ length: 51 }, (_, index) => `verbo-${index}`);
    const fetchMock = vi.fn(async (url: string) => {
      const params = new URL(url, "http://localhost").searchParams;
      if (url.includes("/verbi?")) return { ok: true, json: async () => ({ values: verbs.slice(25), nextCursor: null }) };
      const verb = params.get("verb");
      if (!verb) return { ok: true, json: async () => ({ verbs: verbs.slice(0, 25), nextCursor: "page-2", tables: [], tenses: [] }) };
      return { ok: true, json: async () => ({ verb, verbs: [], tenses: ["presente"], tables: params.has("tense") ? [tables[0]] : [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<ConjugationStudy />); const dialog = await screen.findByRole("dialog"); const view = within(dialog);
      await view.findByLabelText("verbo-50", { exact: true });
      await user.click(view.getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      await user.click(await view.findByLabelText("presente", { exact: true }));
      await view.findByText("51 verbi · 1 tempo · 306 forme");
      expect(view.getByText(/La selezione contiene 306 campi/)).toBeInTheDocument();
      await user.click(view.getByRole("button", { name: "Inizia lo studio" }));
      expect(screen.getAllByRole("textbox")).toHaveLength(306);
    } finally { vi.unstubAllGlobals(); }
  });

  it("blocks a selection with no available combination without inventing forms", async () => {
    const user = userEvent.setup(); setup();
    try {
      const dialog = await screen.findByRole("dialog"); const view = within(dialog);
      await user.click(await view.findByLabelText("andare", { exact: true }));
      await user.click(await view.findByLabelText("gerundio", { exact: true }));
      await user.click(view.getByLabelText("potere", { exact: true }));
      await user.click(view.getByRole("button", { name: "Rimuovi andare" }));
      await view.findByText("Nessuna combinazione disponibile. Modifica la selezione.");
      expect(view.getByText("potere: non disponibili — gerundio.")).toBeInTheDocument();
      expect(view.getByRole("button", { name: "Inizia lo studio" })).toBeDisabled();
    } finally { vi.unstubAllGlobals(); }
  });

});


describe("study preview request concurrency", () => {
  function delayedTransport(cancelImmediately: boolean) {
    const verbs = Array.from({ length: 8 }, (_, index) => `verbo-${index}`);
    type Pending = { verb: string; tenses: string[]; signal: AbortSignal; settled: boolean; finish: () => void; fail: () => void };
    const pending: Pending[] = [];
    let active = 0, maximum = 0;
    const fetchMock = vi.fn((url: string, options: RequestInit) => {
      const params = new URL(url, "http://localhost").searchParams;
      const verb = params.get("verb");
      if (!verb) return Promise.resolve({ ok: true, json: async () => ({ verbs, tables: [], tenses: [] }) });
      const signal = options.signal as AbortSignal;
      expect(signal.aborted).toBe(false);
      active++; maximum = Math.max(maximum, active);
      let resolve!: (value: unknown) => void, reject!: (reason: unknown) => void;
      // Headers arrive immediately; the response body remains in flight.
      const body = new Promise((yes, no) => { resolve = yes; reject = no; });
      const request: Pending = { verb, tenses: params.getAll("tense"), signal, settled: false, finish: () => settle(false), fail: () => settle(true) };
      function settle(failed: boolean) {
        if (request.settled) return;
        request.settled = true; active--;
        signal.removeEventListener("abort", abort);
        if (failed) reject(new DOMException("Aborted", "AbortError"));
        else {
          const source = studyQuestions([verb!], request.tenses);
          resolve({ verb, verbs: [], tenses: ["presente", "gerundio"], tables: studyTables(source.questions, request.tenses, source.keys) });
        }
      }
      function abort() { if (cancelImmediately) request.fail(); }
      signal.addEventListener("abort", abort, { once: true });
      pending.push(request);
      return Promise.resolve({ ok: true, json: () => body });
    });
    vi.stubGlobal("fetch", fetchMock);
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const rendered = render(<ConjugationStudy />);
    return { ...rendered, pending, get active() { return active; }, get maximum() { return maximum; } };
  }

  it.each([true, false])("shares four actual in-flight slots across rapid generations (prompt cancellation: %s)", async promptCancellation => {
    const user = userEvent.setup(); const transport = delayedTransport(promptCancellation);
    try {
      const dialog = within(await screen.findByRole("dialog"));
      await user.click(await dialog.findByLabelText("verbo-0", { exact: true }));
      await waitFor(() => expect(transport.pending).toHaveLength(1));
      await act(async () => transport.pending[0].finish());
      await user.click(await dialog.findByLabelText("presente", { exact: true }));
      await waitFor(() => expect(transport.pending).toHaveLength(2));
      await act(async () => transport.pending[1].finish());
      await dialog.findByText("1 verbo · 1 tempo · 6 forme");
      await user.click(dialog.getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      await waitFor(() => expect(transport.active).toBe(4));
      const initial = transport.pending.slice(2);
      expect(initial).toHaveLength(4);
      const initialSignal = initial[0].signal;
      // Supersede while four response bodies are still pending, then supersede again.
      await user.click(dialog.getByLabelText("gerundio", { exact: true }));
      expect(initialSignal.aborted).toBe(true);
      await user.click(dialog.getByLabelText("presente", { exact: true }));
      await user.click(dialog.getByLabelText("presente", { exact: true }));
      expect(transport.maximum).toBe(4);
      expect(transport.pending.filter(request => request.signal === initialSignal)).toHaveLength(4);
      if (!promptCancellation) {
        // Abort has not settled these bodies: new generations must wait.
        expect(transport.active).toBe(4); expect(transport.pending).toHaveLength(6);
        await act(async () => initial[0].finish());
        await waitFor(() => expect(transport.pending).toHaveLength(7));
        expect(transport.active).toBe(4);
      }
      // Drain the latest generation while deliberately retaining three stale bodies.
      for (let iteration = 0; iteration < 40; iteration++) {
        const latest = transport.pending.filter(request => !request.settled && !request.signal.aborted);
        if (!latest.length) break;
        await act(async () => latest.forEach(request => request.finish()));
        expect(transport.active).toBeLessThanOrEqual(4);
      }
      await dialog.findByText("8 verbi · 2 tempi · 56 forme");
      const requestsBeforeStale = transport.pending.length;
      await act(async () => transport.pending.filter(request => !request.settled).forEach(request => request.finish()));
      expect(transport.pending).toHaveLength(requestsBeforeStale);
      expect(transport.active).toBe(0); expect(transport.maximum).toBe(4);
      expect(dialog.getByText("8 verbi · 2 tempi · 56 forme")).toBeInTheDocument();
      await user.click(dialog.getByRole("button", { name: "Inizia lo studio" }));
      expect(screen.getAllByRole("textbox")).toHaveLength(56);
    } finally { transport.unmount(); vi.unstubAllGlobals(); }
  });

  it.each([true, false])("aborts pending work on unmount and never starts queued requests (prompt cancellation: %s)", async promptCancellation => {
    const user = userEvent.setup(); const transport = delayedTransport(promptCancellation);
    try {
      const dialog = within(await screen.findByRole("dialog"));
      await dialog.findByLabelText("verbo-7", { exact: true });
      await user.click(dialog.getByRole("checkbox", { name: /^(Tutti|Risultati) \(/ }));
      await waitFor(() => expect(transport.active).toBe(4));
      const count = transport.pending.length;
      transport.unmount();
      expect(transport.pending.every(request => request.signal.aborted)).toBe(true);
      if (!promptCancellation) expect(transport.active).toBe(4);
      await act(async () => transport.pending.forEach(request => request.finish()));
      expect(transport.pending).toHaveLength(count); expect(transport.active).toBe(0); expect(transport.maximum).toBe(4);
    } finally { transport.unmount(); vi.unstubAllGlobals(); }
  });
});
