import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { validateQuizJson, splitQuestionData } from "@/lib/validation/import-schema";
import { prepareSubtopicImport } from "@/lib/admin/subtopic-import";
import { subtopicQuiz, legacySubtopicQuiz } from "@/tests/fixtures/subtopics";
import { basicQuiz, conjugationQuiz, pronounQuiz } from "@/tests/fixtures/import-schema";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { practiceDefaults, practiceConfiguration } from "@/lib/catalog/practice-configuration";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { selectionFiltersSchema } from "@/lib/attempts/validation";
import { VerbMultiSelector } from "@/components/verb-multi-selector";
import { UNSUBDIVIDED } from "@/lib/quiz/subtopics";
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { AdminAdvancedImport as AdminImport } from "@/components/admin-advanced-import";
import { importReport } from "@/lib/admin/subtopic-import";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { issueAttempt, verifyAttempt } from "@/lib/attempts/envelope";
import { createHmac } from "node:crypto";
import { deflateRawSync } from "node:zlib";

it.each([false, true])("validates published subtopics including mixed content %s and preserves every field", mixed => {
  const data = subtopicQuiz(mixed);
  expect(validateQuizJson(JSON.stringify(data), { mode: "publish" })).toEqual({ success: true, data, warnings: [] });
  const { subjects: [subject] } = getPracticeFilters(data.questions.map(q => q.metadata!), data.edition.settings, data.filters);
  const initial = practiceDefaults(subject);
  expect((initial.subtopic as string[]).length).toBe(mixed ? 3 : 2);
  expect(practiceConfiguration(subject, initial)?.count).toBe(4);
  expect(practiceConfiguration(subject, { subtopic: [] })).toBeUndefined();
  expect(practiceConfiguration(subject, { subtopic: ["luogo"] })?.count).toBe(2);
  if (mixed) expect(practiceConfiguration(subject, { subtopic: [UNSUBDIVIDED] })?.count).toBe(1);
});
it.each([null, "", "A", "a_b", "a--b", "a-", "-a", "a\n", "a\r", "à", "a".repeat(121), 7, {}, []])("rejects invalid metadata subtopic %j under the installed DB contract", value => {
  const data = subtopicQuiz(); Object.assign(data.questions[0].metadata!, { subtopic: value });
  expect(validateQuizJson(JSON.stringify(data), { mode: "draft" })).toMatchObject({ success: false, errors: expect.arrayContaining([expect.objectContaining({ path: "questions[0].metadata.subtopic" })]) });
});
it("preserves legacy groups, default multi-category rejection and mandatory conversion confirmation", () => {
  expect(validateQuizJson(JSON.stringify(basicQuiz()), { mode: "publish" }).success).toBe(true);
  const raw = JSON.stringify(legacySubtopicQuiz());
  expect(prepareSubtopicImport(raw).success).toBe(false);
  expect(prepareSubtopicImport(raw, { destination: "preposizioni", confirmed: false })).toMatchObject({ success: false, errors: [{ path: "conversion.confirmed" }] });
  for (const destination of ["", "ne", "pronouns", "conjugation", "pre posizioni"]) expect(prepareSubtopicImport(raw, { destination, confirmed: true }).success).toBe(false);
  const result = prepareSubtopicImport(raw, { destination: "preposizioni", confirmed: true });
  expect(result.success).toBe(true); if (!result.success) return;
  expect(result.report).toMatchObject({ total: 4, subtopicCount: 2, category: "preposizioni", converted: true });
  result.data.questions.forEach((q, i) => expect({ ...q, metadata: legacySubtopicQuiz().questions[i].metadata }).toEqual(legacySubtopicQuiz().questions[i]));
  expect(validateQuizJson(JSON.stringify(result.data), { mode: "publish" }).success).toBe(true);
});
it("does not repair malformed questions, duplicate IDs, slug collisions or conflicting declarations", () => {
  for (const change of ["duplicate", "answer", "collision", "label"]) {
    const data = legacySubtopicQuiz();
    if (change === "duplicate") data.questions[1].id = data.questions[0].id;
    if (change === "answer" && data.questions[0].type === "multiple-choice") data.questions[0].correctOptionId = "missing";
    if (change === "collision") { data.filters = []; data.questions[0].metadata = { category: "A!" }; data.questions[1].metadata = { category: "A?" }; }
    if (change === "label") { const modern = subtopicQuiz(); modern.filters[0].labels!.push({ value: "luogo", label: "Altro nome" }); expect(prepareSubtopicImport(JSON.stringify(modern)).success).toBe(false); continue; }
    expect(prepareSubtopicImport(JSON.stringify(data), { destination: "preposizioni", confirmed: true }).success).toBe(false);
  }
});
it("preserves exactly 1,770 synthetic mixed-format questions over 22 subtopics", () => {
  const data = legacySubtopicQuiz(); data.filters = [];
  const original = data.questions;
  data.questions = Array.from({ length: 1770 }, (_, i) => ({ ...structuredClone(original[i % original.length]), id: `synthetic-${i}`, metadata: { category: `Tema sintetico ${i % 22}` } }));
  const result = prepareSubtopicImport(JSON.stringify(data), { destination: "preposizioni", confirmed: true });
  expect(result.success).toBe(true); if (!result.success) return;
  expect(result.report.subtopicCount).toBe(22); expect(result.data.questions).toHaveLength(1770);
  expect(result.report.subtopics.reduce((sum, item) => sum + item.count, 0)).toBe(1770);
  result.data.questions.forEach((q, i) => expect({ ...q, metadata: data.questions[i].metadata }).toEqual(data.questions[i]));
});
it("keeps size/count limits, unique IDs and the one-category rule", () => {
  const data = subtopicQuiz(); data.questions[1].metadata!.category = "altro";
  expect(validateQuizJson(JSON.stringify(data), { mode: "draft" }).success).toBe(false);
  expect(prepareSubtopicImport(" ".repeat(2097153)).success).toBe(false);
  const tooMany = subtopicQuiz(false, 5001);
  expect(prepareSubtopicImport(JSON.stringify(tooMany)).success).toBe(false);
});
it("rejects labels that render identically, including collisions with the mixed-content choice", () => {
  const whitespace = subtopicQuiz();
  whitespace.filters[0].labels = [{ value: "luogo", label: "Tema comune" }, { value: "tempo", label: "Tema  comune" }];
  const declared = subtopicQuiz(true);
  declared.filters[0].labels![0].label = "Senza sottoargomento";
  const fallback = subtopicQuiz(true);
  fallback.filters = [];
  fallback.questions[0].metadata!.subtopic = "senza-sottoargomento";
  for (const data of [whitespace, declared, fallback]) {
    for (const mode of ["draft", "publish"] as const) {
      expect(validateQuizJson(JSON.stringify(data), { mode })).toMatchObject({ success: false,
        errors: expect.arrayContaining([expect.objectContaining({ message: expect.stringMatching(/ambig|distinto/) })]) });
    }
  }
  // The ordinary label remains valid when there is no unassigned pool.
  declared.questions[3].metadata!.subtopic = "tempo";
  expect(validateQuizJson(JSON.stringify(declared), { mode: "publish" }).success).toBe(true);
});
it("filters union pools server-side, rejects forged values and preserves conjugation/pronoun invariants", () => {
  const data = subtopicQuiz(true);
  const pool = data.questions.map(q => splitQuestionData(q).publicQuestion);
  for (const selected of [["luogo"], ["luogo", "tempo"], [UNSUBDIVIDED]]) {
    const questions = selectAttemptQuestions(pool, { family: ["grammar"], category: ["preposizioni"], subtopic: selected }, data.edition.settings);
    expect(questions.map(q => q.id).sort()).toEqual(pool.filter(q => selected.includes(q.metadata?.subtopic ?? UNSUBDIVIDED)).map(q => q.id).sort());
    expect(new Set(questions.map(q => q.id)).size).toBe(questions.length);
    expect(JSON.stringify(questions)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  }
  for (const selected of [[], ["forged"]]) expect(() => selectAttemptQuestions(pool, { subtopic: selected }, data.edition.settings)).toThrow();
  expect(selectionFiltersSchema.safeParse({ subtopic: ["a\n"] }).success).toBe(false);
  for (const special of [conjugationQuiz(), pronounQuiz()]) expect(() => selectAttemptQuestions(special.questions.map(q => splitQuestionData(q).publicQuestion), { subtopic: ["luogo"] }, special.edition.settings)).toThrow();
});
it("merges declared labels without losing metadata and rejects conflicting labels", () => {
  const base = subtopicQuiz(); const incoming = subtopicQuiz(); incoming.questions = incoming.questions.map(q => ({ ...q, id: `extra-${q.id}` }));
  const result = mergeIncremental(base, JSON.stringify(incoming)); expect(result.success).toBe(true);
  incoming.filters[0].labels![0].label = "Etichetta diversa";
  expect(mergeIncremental(base, JSON.stringify(incoming)).success).toBe(false);
});
it("reuses the responsive searchable dialog for 100 subtopics, retaining draft/search and cancel semantics", async () => {
  const onChange = vi.fn(); const user = userEvent.setup();
  const options = Array.from({ length: 100 }, (_, i) => ({ value: `tema-${i}`, label: `Tema ${String(i).padStart(3, "0")}` }));
  render(<VerbMultiSelector control={{ key: "subtopic", label: "Sottoargomenti", multiple: true, options }} values={options.map(o => o.value)} onChange={onChange} />);
  await user.click(screen.getByRole("button", { name: "Sottoargomenti" }));
  expect(screen.getByRole("searchbox")).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Deseleziona tutti" }));
  await user.type(screen.getByRole("searchbox"), "000"); await user.click(screen.getByRole("checkbox", { name: "Tema 000" }));
  await user.clear(screen.getByRole("searchbox")); await user.type(screen.getByRole("searchbox"), "099"); await user.click(screen.getByRole("checkbox", { name: "Tema 099" }));
  await user.click(screen.getByRole("button", { name: "Conferma selezione (2)" })); expect(onChange).toHaveBeenCalledWith(["tema-0", "tema-99"]);
  await user.click(screen.getByRole("button", { name: "Sottoargomenti" })); await user.click(screen.getByRole("button", { name: "Deseleziona tutti" }));
  await user.click(screen.getByRole("button", { name: "Annulla" })); expect(onChange).toHaveBeenCalledTimes(1);
});

it("previews the complete question prompt, readable correct choice and typed alternatives before saving", async () => {
  const data = subtopicQuiz();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 200, json: async () => ({ preview: true, data, report: importReport(data, false), token: "preview" }) }));
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), "contenuto");
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(await screen.findByRole("heading", { name: data.questions[0].prompt })).toBeVisible();
  expect(screen.getByText("Risposte corrette: lo", { exact: true })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Domanda successiva" }));
  expect(screen.getByRole("heading", { name: data.questions[1].prompt })).toBeVisible();
  expect(screen.getByText("Risposte corrette: sono andato; sono andata", { exact: true })).toBeVisible();
});

it("does not send an incomplete preview or carry its operation flag into the save", async () => {
  const data = basicQuiz();
  const fetcher = vi.fn().mockResolvedValueOnce({ status: 200, json: async () => ({ preview: true, data,
    report: { category: "Articoli", group: "Gruppo 1", total: 2, subtopicCount: 0, subtopics: [] }, token: "preview-proof" }) })
    .mockResolvedValueOnce({ status: 201, json: async () => ({ id: "40000000-0000-4000-8000-000000000001" }) });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminImport />);
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(fetcher).not.toHaveBeenCalled();
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), "contenuto");
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  await user.click(await screen.findByRole("button", { name: "Valida e salva bozza" }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0][1].headers).toHaveProperty("X-Import-Preview", "true");
  expect(fetcher.mock.calls[1][1].headers).not.toHaveProperty("X-Import-Preview");
});

it("compresses large signed selections within retry limits while preserving legacy, session and signature checks", () => {
  vi.stubEnv("ATTEMPT_SIGNING_SECRET", "a".repeat(64));
  const data = subtopicQuiz(false, 1770), session = "b".repeat(64);
  const make = (count: number) => issueAttempt("30000000-0000-4000-8000-000000000001", "40000000-0000-4000-8000-000000000001", { subtopic: ["luogo", "tempo"] }, data.questions.slice(0, count).map(q => splitQuestionData(q).publicQuestion), session);
  const small = make(2), large = make(1770);
  expect(small.envelope.startsWith("z_")).toBe(false); expect(large.envelope.startsWith("z_")).toBe(true);
  expect(Buffer.byteLength(JSON.stringify({ previousEnvelope: large.envelope }))).toBeLessThan(64000);
  for (const item of [small, large]) {
    expect(verifyAttempt(item.envelope, session)).toEqual(item.context);
    expect(() => verifyAttempt(item.envelope, "c".repeat(64))).toThrow();
    expect(() => verifyAttempt(item.envelope, session, item.context.expiresAt)).toThrow();
    expect(() => verifyAttempt(item.envelope.slice(0, -3) + "aaa", session)).toThrow();
  }
  const signed = (payload: string) => `${payload}.${createHmac("sha256", Buffer.from("a".repeat(64), "hex")).update(`iip-attempt-v1\0${payload}`).digest("base64url")}`;
  expect(() => verifyAttempt(signed("z_invalid"), session)).toThrow();
  expect(() => verifyAttempt(signed(`z_${deflateRawSync(Buffer.alloc(2097153, 32)).toString("base64url")}`), session)).toThrow();
});
