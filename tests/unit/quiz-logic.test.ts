import { describe, expect, it, vi } from "vitest";
import { CONJUGATION_PERSONS, PRONOUN_CATEGORIES, LEGACY_PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { randomIndex, shuffle } from "@/lib/quiz/random";
import { filterQuestions, selectQuestions, type QuestionFilters } from "@/lib/quiz/selection";
import { scoreAnswer, scoreQuiz } from "@/lib/quiz/scoring";
import { splitQuestionData, validateQuizJson, type ProtectedAnswer } from "@/lib/validation/import-schema";
import { basicQuiz, conjugationQuiz, expandedPool, pronounQuiz } from "../fixtures/import-schema";

vi.mock("server-only", () => ({}));

const noShuffle = { shuffleQuestions: false, shuffleOptions: false };
const shuffled = { shuffleQuestions: true, shuffleOptions: true };
const publicQuestions = (quiz: ReturnType<typeof basicQuiz>) => quiz.questions.map((q) => splitQuestionData(q).publicQuestion);
const ids = (questions: readonly PublicQuestion[]) => questions.map((q) => q.id);
const select = (questions: readonly PublicQuestion[], filters: QuestionFilters = {}, random = () => 0) =>
  selectQuestions(questions, filters, noShuffle, { random });

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(freezeDeep);
    Object.freeze(value);
  }
  return value;
}

describe("quiz-logic filtering", () => {
  const pool = [
    ...publicQuestions(conjugationQuiz(["andare", "essere"])),
    ...publicQuestions(pronounQuiz()),
    ...publicQuestions(basicQuiz()),
  ];

  it.each([
    [{ category: ["direct-stressed"] }, 8],
    [{ verb: ["andare"] }, 6],
    [{ tense: ["passato prossimo"] }, 12],
    [{ person: ["lui/lei"] }, 2],
    [{ pronounVariant: ["lui", "lei"] }, 8],
    [{ verb: ["andare"], tense: ["passato prossimo"], person: ["io", "tu"] }, 2],
    [{ category: ["direct-stressed"], pronounVariant: ["lui"] }, 1],
    [{ verb: ["andare"], category: ["direct-stressed"] }, 0],
    [{ verb: [] }, 0],
    [{ verb: ["Andare"] }, 0],
    [{ tense: ["futuro"] }, 0],
  ] satisfies [QuestionFilters, number][])("applies exact metadata filters %j", (filters, count) => {
    const result = filterQuestions(pool, filters);
    expect(result).toHaveLength(count);
    for (const question of result) for (const [key, values] of Object.entries(filters)) {
      expect(values).toContain(question.metadata?.[key as keyof NonNullable<PublicQuestion["metadata"]>]);
    }
  });

  it("treats omitted filters as unrestricted and preserves original order", () => {
    expect(filterQuestions(pool)).toEqual(pool);
    expect(filterQuestions([])).toEqual([]);
  });

  it("does not mutate frozen questions or filter arrays", () => {
    const frozen = freezeDeep(structuredClone(pool));
    const filters = freezeDeep({ verb: ["andare"] });
    expect(filterQuestions(frozen, filters)).toHaveLength(6);
    expect(frozen).toEqual(pool);
  });
});

describe("quiz-logic slot selection", () => {
  it.each([1, 3, 5])("selects six distinct persons from %i questions per slot", (copies) => {
    const quiz = expandedPool(conjugationQuiz(), copies);
    expect(validateQuizJson(JSON.stringify(quiz), { mode: "publish" }).success).toBe(true);
    const result = select(publicQuestions(quiz), { verb: ["andare"], tense: ["passato prossimo"] }, () => 0.999);
    expect(result).toHaveLength(6);
    expect(result.map((q) => q.metadata?.person)).toEqual(CONJUGATION_PERSONS);
    expect(result.every((q) => q.id.endsWith(`exercise-${copies}`))).toBe(true);
  });

  it("samples uneven pools with a controlled source, not always the first question", () => {
    const pool = publicQuestions(conjugationQuiz());
    pool.push({ ...pool[0], id: "extra-io-1" }, { ...pool[0], id: "extra-io-2" });
    expect(select(pool)[0].id).toBe(pool[0].id);
    expect(select(pool, {}, () => 0.5)[0].id).toBe("extra-io-1");
    expect(select(pool, {}, () => 0.999)[0].id).toBe("extra-io-2");
    expect(select(pool)).toHaveLength(6);
  });

  it("selects every chosen verb/tense pair and excludes other tenses/verbs", () => {
    const base = publicQuestions(conjugationQuiz(["andare", "essere", "avere"]));
    const pool = [...base, ...base.map((q) => ({ ...q, id: `${q.id}-presente`, metadata: { ...q.metadata, tense: "presente" } }))];
    const result = select(pool, { verb: ["andare", "essere"], tense: ["presente", "passato prossimo"] });
    expect(result).toHaveLength(24);
    expect(new Set(result.map((q) => q.metadata?.verb))).toEqual(new Set(["andare", "essere"]));
    expect(select(pool, { verb: ["essere"], tense: ["presente"] })).toHaveLength(6);
  });

  it("supports a synthetic 50-verb selection", () => {
    expect(select(publicQuestions(conjugationQuiz(Array.from({ length: 50 }, (_, i) => `verbo-${i}`))))).toHaveLength(300);
  });

  it.each(Object.keys(PRONOUN_CATEGORIES))("selects eight variants for %s", (category) => {
    const result = select(publicQuestions(pronounQuiz()), { category: [category] });
    expect(result).toHaveLength(8);
    expect(result.map((q) => q.metadata?.pronounVariant)).toEqual(Object.keys(LEGACY_PRONOUN_VARIANTS));
    expect(result.every((q) => q.metadata?.category === category)).toBe(true);
  });

  it.each([1, 5])("selects 32 questions across four categories from %i copies per slot", (copies) => {
    const pool = publicQuestions(expandedPool(pronounQuiz(), copies));
    const result = select(pool, { category: Object.keys(PRONOUN_CATEGORIES) }, () => 0.999);
    expect(result).toHaveLength(32);
    expect(new Set(ids(result)).size).toBe(32);
    expect(result.every((q) => q.id.endsWith(`exercise-${copies}`))).toBe(true);
  });

  it("samples uneven pronoun slots independently", () => {
    const pool = publicQuestions(pronounQuiz());
    pool.push({ ...pool[0], id: "extra-pronoun" });
    expect(select(pool, { category: ["direct-unstressed"] }, () => 0.999)[0].id).toBe("extra-pronoun");
  });

  it("retains all general grammar and samples specialized groups exactly once in a mixed pool", () => {
    const general = publicQuestions(basicQuiz());
    general[0].metadata = { category: "articoli" };
    // An inherited object property is an ordinary category, not a reserved ID.
    general[1].metadata = { category: "toString" };
    const pool = [...general, ...publicQuestions(expandedPool(conjugationQuiz(), 3)), ...publicQuestions(expandedPool(pronounQuiz(), 5))];
    const result = select(pool);
    expect(result).toHaveLength(40);
    expect(new Set(ids(result)).size).toBe(40);
    expect(result).toEqual(expect.arrayContaining(general));
    expect(select(pool, { category: ["articoli"] })).toEqual([general[0]]);
    expect(select(pool, { category: ["articoli", "direct-stressed"] })).toHaveLength(9);
  });

  it("preserves all generic questions without an arbitrary count limit", () => {
    const question = publicQuestions(basicQuiz())[1];
    const pool = Array.from({ length: 40 }, (_, i) => ({ ...question, id: `generic-${i}` }));
    expect(select(pool)).toEqual(pool);
    expect(select([question])).toEqual([question]);
  });

  it.each([
    { person: ["io"] },
    { person: ["io", "tu", "noi", "voi", "loro"] },
  ] satisfies QuestionFilters[])("rejects incomplete person filters %j", (filters) => {
    expect(() => select(publicQuestions(conjugationQuiz()), filters)).toThrow(/completa/);
  });

  it("rejects partial pronoun variants and keeps persons distinct from variants", () => {
    expect(() => select(publicQuestions(pronounQuiz()), { pronounVariant: ["io", "lui"] })).toThrow(/completa/);
    expect(filterQuestions(publicQuestions(pronounQuiz()), { person: ["io"] })).toEqual([]);
    expect(filterQuestions(publicQuestions(conjugationQuiz()), { pronounVariant: ["io"] })).toEqual([]);
  });

  it("rejects missing coverage even if the pool is large", () => {
    const conjugations = publicQuestions(expandedPool(conjugationQuiz(), 5)).filter((q) => q.metadata?.person !== "loro");
    const pronouns = publicQuestions(expandedPool(pronounQuiz(), 5)).filter((q) => q.metadata?.pronounVariant !== "lei");
    expect(() => select(conjugations)).toThrow(/loro/);
    expect(() => select(pronouns)).toThrow(/lei/);
  });

  it("rejects wholly absent selected verb/tense combinations", () => {
    const pool = publicQuestions(conjugationQuiz(["andare", "essere"]));
    for (const question of pool.slice(6)) question.metadata!.tense = "presente";
    expect(select(pool)).toHaveLength(12); // No invented combinations without explicit filters.
    expect(() => select(pool, { verb: ["andare", "essere"], tense: ["presente", "passato prossimo"] })).toThrow(/completa/);
  });

  it("rejects a reserved category filtered out while other questions remain", () => {
    const pool = [...publicQuestions(conjugationQuiz()), ...publicQuestions(pronounQuiz())];
    expect(() => select(pool, { category: ["direct-stressed"], verb: ["andare"] })).toThrow(/Nessuna/);
    const conjugations = publicQuestions(conjugationQuiz());
    conjugations.forEach((q) => { q.metadata!.category = "articoli"; });
    expect(() => select([...pool, ...conjugations.map((q) => ({ ...q, id: `${q.id}-category` }))], {
      category: ["articoli", "direct-stressed"], verb: ["andare"],
    })).toThrow(/categoria/);
  });

  it("rejects empty and invalid selections before consuming randomness", () => {
    const random = vi.fn(() => 0);
    for (const filters of [{ verb: [] }, { verb: ["inesistente"] }, { tense: ["Presente"] }]) {
      expect(() => select(publicQuestions(conjugationQuiz()), filters, random)).toThrow();
    }
    expect(() => select([])).toThrow(/Nessuna/);
    expect(() => select(publicQuestions(basicQuiz()), { unknown: ["x"] } as QuestionFilters)).toThrow(/Filtro/);
    expect(random).not.toHaveBeenCalled();
  });
});

describe("quiz-logic randomization and retry", () => {
  it("handles zero/one/many items without mutation", () => {
    expect(shuffle([], () => 0)).toEqual([]);
    expect(shuffle([1], () => 0)).toEqual([1]);
    const input = Object.freeze([1, 2, 3, 4]);
    expect(shuffle(input, () => 0)).toEqual([2, 3, 4, 1]);
    expect(shuffle(input, () => 0.999)).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4]);
  });

  it("reaches every three-item permutation through controlled Fisher–Yates choices", () => {
    const permutations = new Set<string>();
    for (let first = 0; first < 3; first++) for (let second = 0; second < 2; second++) {
      const random = vi.fn().mockReturnValueOnce((first + 0.5) / 3).mockReturnValueOnce((second + 0.5) / 2);
      permutations.add(shuffle([1, 2, 3], random).join());
      expect(random).toHaveBeenCalledTimes(2);
    }
    expect(permutations.size).toBe(6);
  });

  it.each([-1, 1, Infinity, NaN])("rejects invalid random output %s", (value) => {
    expect(() => shuffle([1, 2], () => value)).toThrow(/sorgente/);
  });
  it("rejects invalid sampling sizes", () => {
    for (const size of [0, -1, 1.5]) expect(() => randomIndex(size, () => 0)).toThrow();
  });

  it("shuffles question order and each option list independently, preserving key IDs", () => {
    const quiz = basicQuiz();
    quiz.questions = [quiz.questions[0], { ...quiz.questions[0], id: "second" }];
    const pool = publicQuestions(quiz);
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.999).mockReturnValueOnce(0);
    const result = selectQuestions(pool, {}, shuffled, { random });
    expect(ids(result)).toEqual(["second", "pronome-1"]);
    expect(result.map((q) => q.type === "multiple-choice" && q.options.map((o) => o.id))).toEqual([["a", "b"], ["b", "a"]]);
    expect(random).toHaveBeenCalledTimes(3);
    for (const question of result) {
      const key = splitQuestionData(quiz.questions.find((q) => q.id === question.id)!).protectedAnswer;
      expect(scoreAnswer(key, "a")).toBe(true);
      expect(question.type === "multiple-choice" && question.options.find((o) => o.id === "a")?.text).toBe("lo");
    }
  });

  it("respects independent shuffle settings", () => {
    const pool = publicQuestions(basicQuiz());
    const questionOnly = selectQuestions(pool, {}, { ...noShuffle, shuffleQuestions: true }, { random: () => 0 });
    expect(ids(questionOnly)).toEqual(ids(pool).reverse());
    expect(questionOnly[1]).toEqual(pool[0]);
    const optionOnly = selectQuestions(pool, {}, { ...noShuffle, shuffleOptions: true }, { random: () => 0 });
    expect(ids(optionOnly)).toEqual(ids(pool));
    expect(optionOnly[0].type === "multiple-choice" && optionOnly[0].options.map((o) => o.id)).toEqual(["b", "a"]);
  });

  it("resamples on retry and avoids repeated question order even with a constant source", () => {
    const pool = publicQuestions(expandedPool(conjugationQuiz(), 3));
    const first = selectQuestions(pool, {}, shuffled, { random: () => 0.999 });
    const retry = selectQuestions(pool, {}, shuffled, { random: () => 0.999, previousQuestionIds: ids(first) });
    expect(ids(retry)).not.toEqual(ids(first));
    expect(new Set(ids(retry))).toEqual(new Set(ids(first)));
    const fresh = selectQuestions(pool, {}, shuffled, { random: () => 0, previousQuestionIds: ids(first) });
    expect(fresh.every((q) => q.id.endsWith("exercise-1"))).toBe(true);
    expect(first.every((q) => q.id.endsWith("exercise-3"))).toBe(true);
  });

  it("supports a singleton retry and respects disabled draft question shuffling", () => {
    const pool = publicQuestions(basicQuiz()).slice(0, 1);
    expect(ids(selectQuestions(pool, {}, shuffled, { random: () => 0, previousQuestionIds: ids(pool) }))).toEqual(ids(pool));
    const both = publicQuestions(basicQuiz());
    expect(selectQuestions(both, {}, noShuffle, { previousQuestionIds: ids(both) })).toEqual(both);
  });

  it("is reproducible with identical seeded sources", () => {
    const pool = publicQuestions(expandedPool(pronounQuiz(), 5));
    expect(selectQuestions(pool, {}, shuffled, { random: seededRandom(42) })).toEqual(
      selectQuestions(pool, {}, shuffled, { random: seededRandom(42) }),
    );
  });

  it("never mutates frozen inputs and returns independent public data without private extras", () => {
    const quiz = freezeDeep(basicQuiz());
    const before = structuredClone(quiz);
    const result = selectQuestions(quiz.questions, freezeDeep({}), freezeDeep(shuffled), {
      random: () => 0, previousQuestionIds: Object.freeze(ids(quiz.questions)),
    });
    expect(quiz).toEqual(before);
    expect(JSON.stringify(result)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    const multipleChoice = result.find((q) => q.type === "multiple-choice")!;
    if (multipleChoice.type === "multiple-choice") multipleChoice.options[0].text = "modificato";
    expect(quiz).toEqual(before);
    const conjugations = freezeDeep(publicQuestions(conjugationQuiz()));
    select(conjugations)[0].metadata!.verb = "modificato";
    expect(conjugations[0].metadata?.verb).toBe("andare");
  });
});

describe("quiz-logic normalization and scoring", () => {
  const textKey: ProtectedAnswer = { questionId: "text", type: "text-input", acceptedAnswers: ["sono andato", "sono andata"] };
  const optionKey: ProtectedAnswer = { questionId: "choice", type: "multiple-choice", correctOptionId: "a" };

  it.each([
    ["  Sono Andato  ", "sono andato"],
    ["sono   andato", "sono andato"],
    ["\tSONO\nANDATO\u00a0", "sono andato"],
    [" È L'ORA ", "è l'ora"],
    ["L’ACQUA", "l’acqua"],
    [" \n\t ", ""],
  ])("normalizes %j predictably", (input, expected) => {
    expect(normalizeAnswer(input)).toBe(expected);
    expect(normalizeAnswer(normalizeAnswer(input))).toBe(expected);
  });

  it.each(["Sono Andato", "sono   andato", " SONO ANDATA "])("accepts enumerated alternative %s", (answer) => {
    expect(scoreAnswer(textKey, answer)).toBe(true);
  });

  it.each([
    ["è", "e"], ["l'acqua", "lacqua"], ["l'acqua", "l’acqua"],
    ["sono andato", "sono andati"], ["è", "é"],
  ])("preserves meaningful spelling: %s versus %s", (accepted, answer) => {
    expect(scoreAnswer({ questionId: "text", type: "text-input", acceptedAnswers: [accepted] }, answer)).toBe(false);
  });

  it.each([["è", "e\u0300"], ["perché", "perche\u0301"]])("matches canonically equivalent Unicode for %s", (composed, decomposed) => {
    expect(normalizeAnswer(decomposed)).toBe(composed);
    expect(normalizeAnswer(` ${decomposed.toLocaleUpperCase("it-IT")} `)).toBe(composed);
    expect(scoreAnswer({ ...textKey, acceptedAnswers: [composed] }, decomposed)).toBe(true);
    expect(scoreAnswer({ ...textKey, acceptedAnswers: [decomposed] }, composed)).toBe(true);
  });

  it("normalizes accepted answers as well as learner answers", () => {
    expect(scoreAnswer({ ...textKey, acceptedAnswers: ["  SONO   ANDATA "] }, "sono andata")).toBe(true);
  });

  it("scores exact stable option IDs and rejects text, whitespace and case substitutes", () => {
    expect(scoreAnswer(optionKey, "a")).toBe(true);
    for (const answer of ["b", "A", " a ", "lo", "missing"]) expect(scoreAnswer(optionKey, answer)).toBe(false);
  });

  it("scores missing and blank answers incorrect for both types", () => {
    for (const key of [textKey, optionKey]) for (const answer of [undefined, "", "  \t"]) {
      expect(scoreAnswer(key, answer)).toBe(false);
    }
  });

  it("returns correct/incorrect per question and deterministic totals, regardless of response order", () => {
    const result = scoreQuiz([optionKey, textKey], [
      { questionId: "text", answer: "SONO ANDATA" }, { questionId: "choice", answer: "b" },
    ]);
    expect(result).toEqual({
      items: [{ questionId: "choice", correct: false }, { questionId: "text", correct: true }],
      total: 2, attempted: 2, correct: 1, percentage: 50,
    });
  });

  it("covers percentage boundaries and leaves fractions unrounded", () => {
    expect(scoreQuiz([optionKey], []).percentage).toBe(0);
    expect(scoreQuiz([optionKey], [{ questionId: "choice", answer: "a" }]).percentage).toBe(100);
    const keys = [optionKey, textKey, { ...textKey, questionId: "third" }];
    expect(scoreQuiz(keys, [{ questionId: "choice", answer: "a" }]).percentage).toBe(1 / 3 * 100);
    expect(scoreQuiz(keys, [{ questionId: "text", answer: " " }]).attempted).toBe(0);
    expect(() => scoreQuiz([], [])).toThrow(/senza domande/);
  });

  it("rejects foreign/duplicate responses and duplicate trusted keys", () => {
    const answer = { questionId: "choice", answer: "a" };
    expect(() => scoreQuiz([optionKey], [answer, answer])).toThrow(/duplicata/);
    expect(() => scoreQuiz([optionKey], [{ ...answer, questionId: "foreign" }])).toThrow(/estranea/);
    expect(() => scoreQuiz([optionKey, optionKey], [])).toThrow(/duplicati/);
  });

  it("ignores client correctness/score extras and does not mutate trusted keys or responses", () => {
    const keys = freezeDeep([optionKey, textKey]);
    const answers = freezeDeep([{ questionId: "choice", answer: "b", correct: true, score: 100 }]);
    const snapshot = structuredClone({ keys, answers });
    expect(scoreQuiz(keys, answers)).toMatchObject({ total: 2, attempted: 1, correct: 0, percentage: 0 });
    expect({ keys, answers }).toEqual(snapshot);
  });
});
