import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("server-only", () => ({}));
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { availableAttemptSizes, defaultAttemptSize, type AttemptSize } from "@/lib/quiz/attempt-size";
import { conjugationParadigm } from "@/lib/quiz/conjugation-paradigm";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { mixedConjugationQuiz, impersonalQuiz } from "@/tests/fixtures/impersonal";
import { Practice } from "@/components/practice";
const data = multiConjugationQuiz();
const settings = data.edition.settings;
function complete(questions: ReturnType<typeof selectAttemptQuestions>) {
  expect(new Set(questions.map(q => q.id)).size).toBe(questions.length);
  const pairs = new Map<string, typeof questions>();
  for (const q of questions) { const k = JSON.stringify([q.metadata!.verb, q.metadata!.tense]); pairs.set(k, [...(pairs.get(k) ?? []), q]); }
  for (const group of pairs.values()) {
    if (conjugationParadigm(group[0].metadata!.tense!).requiredCount === 1) expect(group).toHaveLength(1);
    else expect(group.map(q => q.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
  }
}
it.each([12, 24, 48, "all"] as const)("selects exact %s with full slots, variants, no keys or duplicate IDs", attemptSize => {
  const picked = selectAttemptQuestions(data.questions, {}, settings, { attemptSize });
  expect(picked).toHaveLength(attemptSize === "all" ? 90 : attemptSize); complete(picked);
  expect(JSON.stringify(picked)).not.toMatch(/acceptedAnswers|explanation|correctOptionId/);
});
it.each([12, 24, 48, "all"] as const)("selects mixed personal/impersonal exact %s", attemptSize => {
  const mixed = mixedConjugationQuiz();
  const pool = mixedConjugationQuiz(["andare", "essere", "avere", "fare"]);
  expect(mixed.questions.length).toBe(40);
  const picked = selectAttemptQuestions(pool.questions, {}, settings, { attemptSize });
  expect(picked).toHaveLength(attemptSize === "all" ? 80 : attemptSize); complete(picked);
});
it("samples proportional neighboring mixed splits and purely impersonal selections", () => {
  const pool = mixedConjugationQuiz(Array.from({ length: 12 }, (_, i) => `verbo${i}`));
  for (const random of [() => 0, () => 0.5, () => 0.99]) {
    const picked = selectAttemptQuestions(pool.questions, { tense: ["presente", "gerundio"] }, settings, { attemptSize: 12, random });
    expect(picked).toHaveLength(12); complete(picked);
    expect(picked.filter(q => !q.metadata!.person)).toHaveLength(random() < 0.714 ? 0 : 6);
  }
  expect(selectAttemptQuestions(impersonalQuiz(pool.filters[0].values).questions, {}, settings, { attemptSize: 24 })).toHaveLength(24);
});
it.each([[[], []], [[6], ["all"]], [[6, 1], ["all"]], [[6, 6], [12, "all"]], [[6, 6, 6, 6], [12, 24, "all"]], [Array(8).fill(6), [12, 24, 48, "all"]]])("computes exact availability from %j", (sizes, expected) => {
  expect(availableAttemptSizes(sizes as number[])).toEqual(expected);
});
it.each([[[12,24,48,"all"],24], [[12,"all"],12], [["all"],"all"], [[],"all"]])("defaults predictably for %j", (available, expected) => {
  expect(defaultAttemptSize(available as AttemptSize[])).toBe(expected);
});
it("retains old all semantics and random per-slot variants", () => {
  const first = selectAttemptQuestions(data.questions, {}, settings, { attemptSize: "all", random: () => 0 });
  expect(first).toEqual(selectAttemptQuestions(data.questions, {}, settings, { random: () => 0 }));
  const second = selectAttemptQuestions(data.questions, {}, settings, { attemptSize: "all", random: () => 0.99 });
  expect(new Set(first.map(q => q.id))).not.toEqual(new Set(second.map(q => q.id)));
});
it("samples different eligible subsets without alphabetical preference or out-of-filter IDs", () => {
  const subsets = new Set<string>();
  for (const random of [() => 0, () => 0.3, () => 0.7, () => 0.99]) {
    const picked = selectAttemptQuestions(data.questions, { verb: ["essere", "avere", "dormire"], tense: ["presente", "imperfetto"] }, settings, { attemptSize: 12, random });
    complete(picked);
    expect(picked.every(q => ["essere", "avere", "dormire"].includes(q.metadata!.verb!) && ["presente", "imperfetto"].includes(q.metadata!.tense!))).toBe(true);
    subsets.add(JSON.stringify([...new Set(picked.map(q => `${q.metadata!.verb}/${q.metadata!.tense}`))].sort()));
  }
  expect(subsets.size).toBeGreaterThan(1);
});
it("rejects empty, impossible and broken coverage even when a smaller valid subset exists", () => {
  for (const pool of [[], multiConjugationQuiz(["andare"], ["presente"]).questions, data.questions.slice(1).filter(q => q.id !== "v0-t0-p0-c1")]) {
    expect(() => selectAttemptQuestions(pool, {}, settings, { attemptSize: 12 })).toThrow();
  }
});
it("handles 300 verbs with a bounded count search", () => {
  const pool = multiConjugationQuiz(Array.from({ length: 300 }, (_, i) => `verbo${i}`), ["presente", "imperfetto"], 1);
  const started = performance.now();
  for (const attemptSize of [12,24,48] as const) { const picked = selectAttemptQuestions(pool.questions, {}, settings, { attemptSize }); expect(picked).toHaveLength(attemptSize); complete(picked); }
  expect(performance.now() - started).toBeLessThan(2000);
});
function mount(pool = data) {
  const subject = getPracticeFilters(pool.questions.map(q => q.metadata!), settings).subjects[0];
  render(<Practice editionId="synthetic" subject={subject} />);
  return userEvent.setup();
}
afterEach(() => vi.unstubAllGlobals());
it.each([[data, 24], [multiConjugationQuiz(["andare", "essere"], ["presente"]),12], [multiConjugationQuiz(["andare"], ["presente"]),"all"]] as const)("renders default and accessible disabled options (%#)", (pool, expected) => {
  mount(pool);
  const group = screen.getByRole("group", { name: "Numero di domande" });
  expect(within(group).getByRole("radio", { name: expected === "all" ? "Tutte le domande disponibili" : new RegExp(`^${expected} domande`) })).toBeChecked();
  if (expected === "all") {
    for (const radio of within(group).getAllByRole("radio").slice(0,3)) { expect(radio).toBeDisabled(); expect(radio).toHaveAccessibleDescription(/Non disponibile/); }
    expect(screen.getByText("6 domande previste")).toBeInTheDocument();
  }
});
it("preserves explicit size through draft/cancel and applied changes, announcing invalidation", async () => {
  const user = mount();
  await user.click(screen.getByRole("radio", { name: /^48 domande/ }));
  await user.click(screen.getByRole("button", { name: "Verbo" }));
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Deseleziona tutti" }));
  expect(screen.getByText("48 domande previste")).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Annulla" }));
  expect(screen.getByRole("radio", { name: /^48 domande/ })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Verbo" }));
  await user.click(within(dialog).getByRole("button", { name: "Deseleziona tutti" }));
  await user.click(within(dialog).getByRole("checkbox", { name: "andare" }));
  await user.click(within(dialog).getByRole("button", { name: "Conferma selezione (1)" }));
  expect(screen.getByRole("radio", { name: /^12 domande/ })).toBeChecked();
  expect(screen.getByText(/La durata scelta non è disponibile/)).toHaveAttribute("role", "status");
  await user.click(screen.getByRole("radio", { name: "Tutte le domande disponibili" }));
  await user.click(screen.getByLabelText("Tempo verbale", { exact: true }));
  await user.click(screen.getByRole("checkbox", { name: "imperfetto" }));
  expect(screen.getByRole("radio", { name: "Tutte le domande disponibili" })).toBeChecked();
  expect(screen.getByText("12 domande previste")).toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "futuro semplice" }));
  expect(screen.getByText("6 domande previste")).toBeInTheDocument();
});
it("sends displayed size/count, not arbitrary IDs, and keeps empty filters blocked", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 503 }); vi.stubGlobal("fetch", fetcher);
  const user = mount();
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ attemptSize: 24, expectedCount: 24 });
  await user.click(screen.getByLabelText("Tempo verbale", { exact: true }));
  await user.click(screen.getByRole("button", { name: "Deseleziona tutti" }));
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  expect(screen.getByRole("radio", { name: "Tutte le domande disponibili" })).toBeDisabled();
});
it("matches independent reachable-sum availability at exact boundaries and for personal/impersonal-only pools", () => {
  for (let personal = 0; personal <= 12; personal++) for (let impersonal = 0; impersonal <= 60; impersonal++) {
    const weights = [...Array<number>(personal).fill(6), ...Array<number>(impersonal).fill(1)];
    let reachable = new Set([0]);
    for (const weight of weights) reachable = new Set([...reachable, ...[...reachable].map(sum => sum + weight)]);
    expect(availableAttemptSizes(weights)).toEqual([
      ...([12,24,48] as const).filter(size => reachable.has(size)), ...(weights.length ? ["all"] : []),
    ]);
    // With six/one costs, a valid pool >= 12 always admits twelve: take two
    // personal pairs, or complete the deficit with single-form combinations.
    if (weights.reduce((sum, weight) => sum + weight, 0) >= 12) expect(reachable.has(12)).toBe(true);
  }
});
it("distributes seeded mixed samples across every eligible verb and both impersonal forms without pair-index bias", () => {
  const pool = mixedConjugationQuiz(Array.from({ length: 8 }, (_, i) => `verbo${i}`));
  let seed = 246813579;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const hits = new Map<string, number>();
  for (let run = 0; run < 1200; run++) {
    const picked = selectAttemptQuestions(pool.questions, {}, settings, { attemptSize: 24, random });
    expect(picked).toHaveLength(24);
    for (const key of new Set(picked.map(q => `${q.metadata!.verb}/${q.metadata!.tense}`))) hits.set(key, (hits.get(key) ?? 0) + 1);
  }
  const counts = pool.filters[0].values.flatMap(verb => pool.filters[1].values.map(tense => hits.get(`${verb}/${tense}`) ?? 0));
  const expected = 1200 * 24 / 160;
  // Compare across paradigms too: uniform feasible splits overrepresented
  // impersonal pairs and fails this bound by far, despite fair within-type shuffles.
  expect(Math.min(...counts)).toBeGreaterThan(expected * 0.65);
  expect(Math.max(...counts)).toBeLessThan(expected * 1.35);
});
