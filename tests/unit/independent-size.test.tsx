import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { Practice } from "@/components/practice";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { supportsIndependentSize, independentAttemptCount } from "@/lib/quiz/independent-size";
import { attemptSizeSchema } from "@/lib/attempts/validation";
import { subtopicQuiz } from "@/tests/fixtures/subtopics";
import { conjugationQuiz, pronounQuiz } from "@/tests/fixtures/import-schema";
import { mixedConjugationQuiz } from "@/tests/fixtures/impersonal";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
const data = subtopicQuiz(true, 120);
const settings = data.edition.settings;
function select(attemptSize: 12 | 24 | 48 | "all", subtopic?: string[], pool = data.questions, random = () => 0.5) {
  return selectAttemptQuestions(pool, { family: ["grammar"], category: ["preposizioni"], ...(subtopic ? { subtopic } : {}) }, settings, { attemptSize, random });
}
it.each([12,24,48,"all"] as const)("samples %s independent questions once with no keys", size => {
  const selected = select(size);
  expect(selected).toHaveLength(size === "all" ? 120 : size);
  expect(new Set(selected.map(q => q.id)).size).toBe(selected.length);
  expect(JSON.stringify(selected)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
});
it.each([[8,12],[19,24],[30,48]] as const)("uses all %s available when requesting %s", (count, size) => {
  expect(select(size, undefined, subtopicQuiz(false, count).questions)).toHaveLength(count);
  expect(independentAttemptCount(size, count)).toBe(count);
});
it.each([["luogo"],["luogo","tempo"],["luogo","tempo","__unassigned"],["__unassigned"]])("filters %j before sampling the union", (...topics) => {
  const selected = select(24, topics);
  const eligible = data.questions.filter(q => topics.includes(q.metadata?.subtopic ?? "__unassigned"));
  expect(selected).toHaveLength(Math.min(24, eligible.length));
  expect(selected.every(q => eligible.some(e => e.id === q.id))).toBe(true);
});
it("rejects empty pools, explicit empty selections and forged subtopics", () => {
  for (const topics of [[],["forged"]]) expect(() => select(24, topics)).toThrow();
  expect(() => select(24, undefined, [])).toThrow();
});
it.each(["none","single","mixed"])("supports %s subtopic configuration and mixed question types", mode => {
  const pool = data.questions.map(q => ({ ...q, metadata: { category: "preposizioni", ...(mode === "none" ? {} : mode === "single" ? { subtopic: "unico" } : q.metadata?.subtopic ? { subtopic: q.metadata.subtopic } : {}) } }));
  const selected = select(48, mode === "single" ? ["unico"] : undefined, pool);
  expect(selected).toHaveLength(48);
  expect(new Set(selected.map(q => q.type)).size).toBe(2);
});
it.each(["multiple-choice", "text-input"] as const)("supports homogeneous %s questions", type => {
  const pool = data.questions.filter(q => q.type === type);
  expect(select(24, undefined, pool)).toHaveLength(24);
});
it("seeded samples reach every question and do not favor a subtopic or type", () => {
  let state = 123456;
  const random = () => { state = (Math.imul(state,1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const hits = new Map<string,number>();
  for (let i=0;i<1200;i++) for (const q of select(24, undefined, data.questions, random)) hits.set(q.id,(hits.get(q.id) ?? 0)+1);
  expect(hits.size).toBe(120);
  for (const count of hits.values()) { expect(count).toBeGreaterThan(170); expect(count).toBeLessThan(310); }
  expect(select(12, undefined, data.questions, () => 0).map(q => q.id)).not.toEqual(select(12, undefined, data.questions, () => 0.99).map(q => q.id));
});
it("preserves source order with shuffle disabled after randomized subset selection", () => {
  const selected = selectAttemptQuestions(data.questions, {}, { ...settings, shuffleQuestions: false }, { attemptSize: 12, random: () => 0 });
  expect(selected).toHaveLength(12);
  expect(selected.map(q => data.questions.findIndex(p => p.id === q.id))).toEqual(selected.map(q => data.questions.findIndex(p => p.id === q.id)).sort((a,b)=>a-b));
  expect(selected.map(q => q.id)).not.toEqual(data.questions.slice(0,12).map(q => q.id));
});
it.each([0,-12,1,12.5,NaN,Infinity,100000,"24",null,{},[]])("rejects invalid size %j", value => {
  expect(attemptSizeSchema.safeParse(value).success).toBe(false);
  expect(() => select(value as 24)).toThrow();
});
it("keeps fixed-slot pronouns and every conjugation paradigm out of the generic capability", () => {
  for (const pool of [conjugationQuiz(), mixedConjugationQuiz(), pronounQuiz()]) expect(supportsIndependentSize(pool.questions.map(q => q.metadata), pool.edition.settings.questionSelection)).toBe(false);
  const pronouns = pronounQuiz();
  expect(supportsIndependentSize(pronouns.questions.map(q => q.metadata), "all-questions")).toBe(true);
  expect(selectAttemptQuestions(pronouns.questions, {}, { ...settings, questionSelection: "all-questions" }, { attemptSize: 12 })).toHaveLength(12);
  expect(selectAttemptQuestions(pronouns.questions, {}, settings)).toHaveLength(32);
  expect(() => selectAttemptQuestions(pronouns.questions, {}, settings, { attemptSize: 12 })).toThrow();
  const verbs = conjugationQuiz();
  expect(selectAttemptQuestions(verbs.questions, {}, settings)).toHaveLength(6);
  expect(() => selectAttemptQuestions(verbs.questions, {}, settings, { attemptSize: 12 })).toThrow();
});
function mount(pool: QuizImportV1 = data) {
  const subject = getPracticeFilters(pool.questions.map(q => q.metadata!), pool.edition.settings, pool.filters).subjects[0];
  render(<Practice editionId="synthetic" subject={subject} />);
  return userEvent.setup();
}
afterEach(() => vi.unstubAllGlobals());
it("defaults to 24 even in small pools, displays availability, and submits the actual count", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 503 }); vi.stubGlobal("fetch", fetcher);
  const user = mount(subtopicQuiz(false, 8));
  expect(screen.getByRole("radio", { name: /^24 domande/ })).toBeChecked();
  expect(screen.getByText("2 sottoargomenti selezionati · 8 domande disponibili")).toBeVisible();
  expect(screen.getByText("Verranno selezionate casualmente 8 domande.")).toBeVisible();
  for (const radio of screen.getAllByRole("radio")) expect(radio).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ editionId: "synthetic", filters: { family: ["grammar"], category: ["preposizioni"], subtopic: ["luogo","tempo"] }, attemptSize: 24, expectedCount: 8 });
});
it("keeps size across confirmed and canceled subtopic changes, warns for large All, blocks none", async () => {
  const user = mount(subtopicQuiz(false,1770));
  await user.click(screen.getByRole("radio", { name: /^48 domande/ }));
  await user.click(screen.getByRole("button", { name: "Sottoargomenti" }));
  let dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Deseleziona tutti" }));
  await user.click(within(dialog).getByRole("button", { name: "Annulla" }));
  expect(screen.getByRole("radio", { name: /^48 domande/ })).toBeChecked();
  await user.click(screen.getByRole("radio", { name: "Tutte le domande — Test completo" }));
  expect(screen.getByText("Hai selezionato 1.770 domande. Il test potrebbe richiedere molto tempo.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Sottoargomenti" })); dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Deseleziona tutti" }));
  await user.click(within(dialog).getByRole("checkbox", { name: "Preposizioni di luogo" }));
  await user.click(within(dialog).getByRole("button", { name: "Conferma selezione (1)" }));
  expect(screen.getByRole("radio", { name: "Tutte le domande — Test completo" })).toBeChecked();
  expect(screen.getByText("1 sottoargomento selezionato · 885 domande disponibili")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Sottoargomenti" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Deseleziona tutti" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Conferma selezione (0)" }));
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  expect(screen.getByText("0 sottoargomenti selezionati · 0 domande disponibili")).toBeVisible();
});
it("explains a start transport limit in Italian",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:false,status:413}));const user=mount();
  await user.click(screen.getByRole("button",{name:"Inizia il test"}));
  expect(screen.getByRole("alert")).toHaveTextContent("La selezione supera il limite tecnico del test.");
});
