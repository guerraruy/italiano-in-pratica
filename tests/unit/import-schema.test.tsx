import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// Vitest is not Next's React Server environment. Production retains the guard.
vi.mock("server-only", () => ({}));

import { splitQuestionData, validateQuizJson, type QuizImportV1 } from "@/lib/validation/import-schema";
import { basicQuiz, conjugationQuiz, expandedPool, pronounQuiz } from "../fixtures/import-schema";

const validate = (quiz: unknown, mode: "draft" | "publish" = "publish") => validateQuizJson(JSON.stringify(quiz), { mode });
const errors = (quiz: unknown, mode: "draft" | "publish" = "publish") => {
  const result = validate(quiz, mode);
  expect(result.success).toBe(false);
  if (result.success) throw new Error("Expected invalid fixture");
  return result.errors;
};

describe("import-schema v1", () => {
  it("validates the exact specification sample as a draft with five warnings", () => {
    const spec = readFileSync("SPEC.md", "utf8");
    const json = spec.match(/```json\n([\s\S]*?)\n```/)?.[1];
    expect(json).toBeDefined();
    const result = validateQuizJson(json!, { mode: "draft" });
    expect(result.success).toBe(true);
    expect(result.warnings).toHaveLength(5);
    expect(validateQuizJson(json!, { mode: "publish" }).success).toBe(false);
  });

  it("rejects mixed primary categories and unclassified questions in both drafts and publishable imports", () => {
    const mixed = conjugationQuiz();
    mixed.filters = [];
    mixed.questions.push({ ...basicQuiz().questions[0], id: "article" });
    for (const mode of ["draft", "publish"] as const) {
      expect(errors(mixed, mode)).toContainEqual(expect.objectContaining({ path: "questions[6].metadata" }));
      const unclassified = basicQuiz(); delete unclassified.questions[0].metadata;
      expect(errors(unclassified, mode)).toContainEqual(expect.objectContaining({ path: "questions[0].metadata.category" }));
    }
  });

  it("keeps the documented complete payload examples publishable", () => {
    const guide = readFileSync("QUIZ_SCHEMA.md", "utf8");
    const supplemental = guide.split("## S-5.3-01 — Personal and impersonal conjugation paradigms");
    expect(supplemental).toHaveLength(2);
    const impersonalSection = supplemental[1].split("\n## ")[0];
    const impersonalExamples = [...impersonalSection.matchAll(/```json\n([\s\S]*?)\n```/g)];
    expect(impersonalExamples).toHaveLength(1);
    for (const [, json] of impersonalExamples) expect(validateQuizJson(json, { mode: "publish" })).toMatchObject({ success: true, warnings: [] });
    const sections = supplemental[0].split("### PM3-08 coverage export — separate structural manifest");
    expect(sections).toHaveLength(2);
    const examples = [...sections[0].matchAll(/```json\n([\s\S]*?)\n```/g)];
    expect(examples).toHaveLength(2);
    for (const [, json] of examples) expect(validateQuizJson(json, { mode: "publish" })).toMatchObject({ success: true, warnings: [] });
    const coverageExamples = [...sections[1].matchAll(/```json\n([\s\S]*?)\n```/g)];
    expect(coverageExamples).toHaveLength(1);
    for (const [, json] of coverageExamples) {
      expect(() => JSON.parse(json)).not.toThrow();
      expect(validateQuizJson(json, { mode: "draft" }).success).toBe(false);
    }
  });

  it("accepts both supported types and multiple explicit answers without modifying content", () => {
    const quiz = basicQuiz();
    const result = validate(quiz);
    expect(result).toEqual({ success: true, data: quiz, warnings: [] });
  });

  it.each([0, 2, "1", null])("rejects unsupported schema version %s", (schemaVersion) => {
    expect(errors({ ...basicQuiz(), schemaVersion })).toContainEqual({ path: "schemaVersion", message: "Versione dello schema non supportata: usa 1." });
  });

  it("rejects unsupported question types with a precise Italian error", () => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[0], type: "matching" }] })[0]).toEqual({ path: "questions[0].type", message: "Tipo di domanda non supportato: usa multiple-choice o text-input." });
  });

  it("rejects duplicate question IDs", () => {
    const quiz = basicQuiz();
    quiz.questions[1].id = quiz.questions[0].id;
    expect(errors(quiz)[0].path).toBe("questions[1].id");
  });

  it("rejects duplicate option IDs within a question", () => {
    const quiz = basicQuiz();
    const question = quiz.questions[0];
    if (question.type !== "multiple-choice") throw new Error("fixture");
    question.options[1].id = "a";
    expect(errors(quiz)[0].path).toBe("questions[0].options[1].id");
  });

  it("allows option IDs to be reused across different questions", () => {
    const quiz = basicQuiz();
    quiz.questions.push({ ...quiz.questions[0], id: "pronome-2" });
    expect(validate(quiz).success).toBe(true);
  });

  it.each([
    ["correctOptionId", undefined, "questions[0].correctOptionId"],
    ["correctOptionId", "missing", "questions[0].correctOptionId"],
    ["options", [], "questions[0].options"],
    ["options", [{ id: "a", text: "lo" }], "questions[0].options"],
  ])("rejects invalid multiple-choice %s=%s", (key, value, path) => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[0], [key]: value }] }).some((issue) => issue.path === path)).toBe(true);
  });

  it.each([undefined, [], ["  "], [4], "sono andato"])("rejects invalid accepted answers %s", (acceptedAnswers) => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[1], acceptedAnswers }] })[0].path).toMatch(/^questions\[0\].acceptedAnswers/);
  });

  it("rejects answer fields for the wrong question type and unknown nested fields", () => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[1], correctOptionId: "a" }] })[0].path).toBe("questions[0].correctOptionId");
    expect(errors({ ...quiz, quiz: { ...quiz.quiz, executable: "alert(1)" } })[0].path).toBe("quiz.executable");
  });

  it.each(["id", "prompt"])("rejects blank required question %s even for drafts", (key) => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[1], [key]: "   " }] }, "draft")[0].path).toBe(`questions[0].${key}`);
  });

  it("rejects invalid slug, edition number, settings and empty quiz", () => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, quiz: { ...quiz.quiz, slug: "Bad slug" } })[0].path).toBe("quiz.slug");
    expect(errors({ ...quiz, edition: { ...quiz.edition, number: 0 } })[0].path).toBe("edition.number");
    expect(errors({ ...quiz, edition: { ...quiz.edition, settings: { ...quiz.edition.settings, correctionMode: "immediate" } } })[0].path).toBe("edition.settings.correctionMode");
    expect(errors({ ...quiz, questions: [] })[0].path).toBe("questions");
  });

  it.each(["{", "[]", "null", '"testo"', '{"schemaVersion":1,}', '{"schemaVersion":NaN}'])("rejects malformed or non-object JSON %s", (json) => {
    const result = validateQuizJson(json, { mode: "draft" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errors[0]).toMatchObject({ path: "$" });
  });

  it("enforces configurable byte limits before parsing, measured in UTF-8", () => {
    const json = JSON.stringify(basicQuiz());
    const maxBytes = Buffer.byteLength(json, "utf8");
    expect(validateQuizJson(json, { mode: "publish", limits: { maxBytes } }).success).toBe(true);
    const result = validateQuizJson(json, { mode: "draft", limits: { maxBytes: maxBytes - 1 } });
    expect(result).toMatchObject({ success: false, errors: [{ path: "$" }] });
    expect(validateQuizJson("è", { mode: "draft", limits: { maxBytes: 1 } })).toMatchObject({ success: false, errors: [{ message: expect.stringContaining("limite") }] });
    expect(validateQuizJson(" ".repeat(2 * 1024 * 1024 + 1), { mode: "draft" })).toMatchObject({ success: false, errors: [{ message: expect.stringContaining("limite") }] });
  });

  it("enforces configurable question counts", () => {
    const quiz = JSON.stringify(basicQuiz());
    expect(validateQuizJson(quiz, { mode: "draft", limits: { maxQuestions: 1 } })).toMatchObject({ success: false, errors: [{ path: "questions", message: "Il limite è di 1 domande per importazione." }] });
    expect(validateQuizJson(quiz, { mode: "publish", limits: { maxQuestions: 2 } }).success).toBe(true);
  });

  it.each([0, -1, 1.5, NaN, Infinity])("fails closed on invalid trusted limit %s", (maxBytes) => {
    expect(() => validateQuizJson("{}", { mode: "draft", limits: { maxBytes } })).toThrow("interi positivi");
  });

  it("accepts exactly six conjugation persons", () => {
    expect(validate(conjugationQuiz())).toMatchObject({ success: true, warnings: [] });
  });

  it("warns for the specification's one-question sample in draft and blocks publication", () => {
    const quiz = conjugationQuiz();
    quiz.questions = [quiz.questions[0]];
    const result = validate(quiz, "draft");
    expect(result).toMatchObject({ success: true, warnings: expect.any(Array) });
    expect(result.warnings).toHaveLength(5);
    expect(errors(quiz)).toHaveLength(5);
    expect(errors(quiz)[0].path).toBe("filters[0].values[0]");
  });

  it("detects missing persons even without declared filters", () => {
    const quiz = conjugationQuiz();
    quiz.filters = [];
    quiz.questions.pop();
    expect(errors(quiz)[0].path).toMatch(/^questions\[\d\].metadata.person$/);
  });

  it("accepts an additional question for a covered person with a unique ID", () => {
    const quiz = conjugationQuiz();
    quiz.questions.push({ ...quiz.questions[0], id: "additional-person-exercise" });
    for (const mode of ["draft", "publish"] as const) {
      expect(validate(quiz, mode)).toEqual({ success: true, data: quiz, warnings: [] });
    }
  });

  it.each([2, 3])("accepts complete conjugation pools with %i exercises per person", (count) => {
    const quiz = expandedPool(conjugationQuiz(), count);
    expect(quiz.questions).toHaveLength(6 * count);
    for (const mode of ["draft", "publish"] as const) {
      expect(validate(quiz, mode)).toEqual({ success: true, data: quiz, warnings: [] });
    }
  });

  it("warns and blocks a large conjugation pool missing a person despite excess questions", () => {
    const quiz = expandedPool(conjugationQuiz(), 3);
    quiz.questions = quiz.questions.filter((question) => question.metadata?.person !== "loro");
    expect(quiz.questions).toHaveLength(15);
    const expected = [{ path: "filters[0].values[0]", message: expect.stringContaining("almeno una domanda per «loro»") }];
    expect(validate(quiz, "draft")).toEqual({ success: true, data: quiz, warnings: expected });
    expect(errors(quiz)).toEqual(expected);
  });

  it("requires coverage separately in each expanded verb/tense group", () => {
    const quiz = expandedPool(conjugationQuiz(["andare", "verbo-sintetico"]), 2);
    const secondTense = quiz.questions.map((question) => ({
      ...question,
      id: `${question.id}-tempo-sintetico`,
      metadata: { ...question.metadata, tense: "tempo sintetico" },
    }));
    quiz.filters[1].values.push("tempo sintetico");
    quiz.questions.push(...secondTense);
    expect(validate(quiz)).toMatchObject({ success: true, warnings: [] });
    quiz.questions = quiz.questions.filter((question) => !(
      question.metadata?.verb === "verbo-sintetico" &&
      question.metadata?.tense === "tempo sintetico" &&
      question.metadata?.person === "tu"
    ));
    expect(errors(quiz)).toEqual([{
      path: "filters[0].values[1]",
      message: expect.stringContaining("verbo-sintetico / tempo sintetico» richiede almeno una domanda per «tu»"),
    }]);
  });

  it("detects wholly absent advertised verb/tense combinations", () => {
    const quiz = conjugationQuiz();
    quiz.filters[1].values.push("imperfetto");
    expect(errors(quiz).filter((issue) => issue.message.includes("imperfetto"))).toHaveLength(6);
  });

  it("supports 50 synthetic verb labels without a hardcoded verb list", () => {
    const quiz = conjugationQuiz(Array.from({ length: 50 }, (_, index) => `verbo-sintetico-${index}`));
    expect(quiz.questions).toHaveLength(300);
    expect(validate(quiz)).toMatchObject({ success: true, warnings: [] });
  });

  it("accepts four pronoun categories with eight variants each", () => {
    const quiz = pronounQuiz();
    expect(quiz.questions).toHaveLength(32);
    expect(validate(quiz)).toMatchObject({ success: true, warnings: [] });
  });

  it("allows an independently complete pronoun category", () => {
    const quiz = pronounQuiz();
    quiz.filters[0].values = [quiz.filters[0].values[0]];
    quiz.questions = quiz.questions.slice(0, 8);
    expect(validate(quiz).success).toBe(true);
  });

  it("detects missing variants and entirely absent pronoun categories", () => {
    const quiz = pronounQuiz();
    quiz.questions.pop();
    expect(errors(quiz)).toHaveLength(1);
    expect(validate(quiz, "draft")).toMatchObject({ success: true, warnings: [{ message: expect.stringContaining("loro (femminile)") }] });
    quiz.questions.push({ ...quiz.questions[0], id: "additional-variant-exercise" });
    expect(errors(quiz)).toHaveLength(1);
    quiz.questions = quiz.questions.slice(0, 8);
    expect(errors(quiz).filter((issue) => issue.message.includes("richiede almeno una domanda"))).toHaveLength(24);
  });

  it("accepts a 40-question pronoun category with five exercises per variant", () => {
    const quiz = pronounQuiz();
    quiz.filters[0].values = ["direct-unstressed"];
    quiz.questions = quiz.questions.filter((question) => question.metadata?.category === "direct-unstressed");
    const pool = expandedPool(quiz, 5);
    expect(pool.questions).toHaveLength(40);
    for (const mode of ["draft", "publish"] as const) {
      expect(validate(pool, mode)).toEqual({ success: true, data: pool, warnings: [] });
    }
  });

  it("accepts 160 questions covering all four pronoun categories", () => {
    const quiz = expandedPool(pronounQuiz(), 5);
    expect(quiz.questions).toHaveLength(160);
    expect(validate(quiz)).toEqual({ success: true, data: quiz, warnings: [] });
  });

  it("accepts uneven pronoun coverage with unique IDs and no filters", () => {
    const quiz = pronounQuiz();
    quiz.filters = [];
    quiz.questions.push(...expandedPool({ ...quiz, questions: [quiz.questions[0]] }, 7).questions);
    expect(validate(quiz)).toEqual({ success: true, data: quiz, warnings: [] });
  });

  it("warns and blocks a 40-question category missing one variant", () => {
    const quiz = pronounQuiz();
    quiz.filters[0].values = ["direct-unstressed"];
    quiz.questions = quiz.questions.filter((question) => question.metadata?.category === "direct-unstressed");
    const pool = expandedPool(quiz, 5);
    pool.questions = pool.questions.filter((question) => question.metadata?.pronounVariant !== "loro-feminine");
    pool.questions.push(...expandedPool({ ...quiz, questions: [quiz.questions[0]] }, 5).questions.map((question) => ({ ...question, id: `${question.id}-extra` })));
    expect(pool.questions).toHaveLength(40);
    const expected = [{ path: "filters[0].values[0]", message: expect.stringContaining("almeno una domanda per «loro (femminile)»") }];
    expect(validate(pool, "draft")).toEqual({ success: true, data: pool, warnings: expected });
    expect(errors(pool)).toEqual(expected);
    pool.filters = [];
    expect(errors(pool)).toEqual([{
      path: "questions[0].metadata.pronounVariant",
      message: expect.stringContaining("almeno una domanda per «loro (femminile)»"),
    }]);
  });

  it.each([conjugationQuiz, pronounQuiz])("still rejects repeated IDs within expanded pools", (fixture) => {
    const quiz = expandedPool(fixture(), 2);
    quiz.questions[1].id = quiz.questions[0].id;
    for (const mode of ["draft", "publish"] as const) {
      expect(errors(quiz, mode)).toEqual([{ path: "questions[1].id", message: `Identificatore della domanda duplicato: «${quiz.questions[1].id}».` }]);
    }
  });

  it("does not apply person/variant coverage rules to unrelated categories", () => {
    const quiz = basicQuiz();
    quiz.filters = [{ key: "category", label: "Categoria", values: ["articoli"] }];
    quiz.questions = [{ ...quiz.questions[0], metadata: { category: "articoli" } }];
    expect(validate(quiz)).toEqual({ success: true, data: quiz, warnings: [] });
  });

  it.each([
    { person: "lui" }, { person: "loro-masculine" }, { verb: "andare" },
    { verb: "andare", tense: "presente", person: "io", pronounVariant: "io", category: "direct-stressed" },
    { pronounVariant: "lui/lei", category: "direct-stressed" },
    { pronounVariant: "io", category: "unknown" },
    { category: "direct-stressed" }, { custom: "unknown" },
  ])("rejects invalid or mixed metadata %s", (metadata) => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, questions: [{ ...quiz.questions[1], metadata }] }, "draft")[0].path).toMatch(/^questions\[0\].metadata/);
  });

  it("validates declared filter keys, unique values, and question membership", () => {
    const quiz = conjugationQuiz();
    expect(errors({ ...quiz, filters: [{ key: "unsupported", label: "Filtro", values: ["x"] }] })[0].path).toBe("filters[0].key");
    quiz.filters[0].values.push("andare");
    expect(errors(quiz)[0].path).toBe("filters[0].values[1]");
    quiz.filters[0].values = ["essere"];
    expect(errors(quiz)[0].path).toBe("questions[0].metadata.verb");
    quiz.filters[0].values = ["andare"];
    quiz.filters.push(quiz.filters[0]);
    expect(errors(quiz)[0].path).toBe("filters[2].key");
  });

  it.each([["person", "lui"], ["pronounVariant", "lui/lei"]])("rejects unsupported %s filter value %s", (key, value) => {
    expect(errors({ ...basicQuiz(), filters: [{ key, label: "Filtro", values: [value] }] })[0].path).toBe("filters[0].values[0]");
  });

  it("requires declared metadata on every question and warns for unused draft filter values", () => {
    const quiz = basicQuiz();
    expect(errors({ ...quiz, filters: [{ key: "category", label: "Categoria", values: ["accordo"] }] })[0].path).toBe("questions[0].metadata.category");
    quiz.questions.forEach((question) => { question.metadata = { category: "accordo" }; });
    quiz.filters = [{ key: "category", label: "Categoria", values: ["accordo", "articoli"] }];
    expect(validate(quiz, "draft")).toMatchObject({ success: true, warnings: [{ path: "filters[0].values[1]" }] });
    expect(errors(quiz)[0].path).toBe("filters[0].values[1]");
  });

  it("warns about shuffleQuestions=false in drafts and rejects publication; options remain configurable", () => {
    const quiz = basicQuiz();
    quiz.edition.settings.shuffleOptions = false;
    expect(validate(quiz).success).toBe(true);
    quiz.edition.settings.shuffleQuestions = false;
    expect(validate(quiz, "draft")).toMatchObject({ success: true, warnings: [{ path: "edition.settings.shuffleQuestions" }] });
    expect(errors(quiz)[0].path).toBe("edition.settings.shuffleQuestions");
  });

  it("separates answer keys and all explanations from explicit public projections", () => {
    const quiz = basicQuiz();
    const projections = quiz.questions.map(splitQuestionData);
    expect(projections[0].publicQuestion).toEqual({ id: quiz.questions[0].id, metadata: quiz.questions[0].metadata, type: "multiple-choice", prompt: quiz.questions[0].prompt, options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }] });
    for (const { publicQuestion, protectedAnswer } of projections) {
      expect(publicQuestion).not.toHaveProperty("explanation");
      expect(publicQuestion).not.toHaveProperty("acceptedAnswers");
      expect(publicQuestion).not.toHaveProperty("correctOptionId");
      expect(protectedAnswer).toHaveProperty("explanation");
      expect(protectedAnswer).toHaveProperty("questionId", publicQuestion.id);
    }
    expect(projections[1].protectedAnswer).toHaveProperty("acceptedAnswers", ["sono andato", "sono andata"]);
    expect(projections[0].protectedAnswer).toHaveProperty("correctOptionId", "a");
    const conjugation = conjugationQuiz().questions[0];
    const split = splitQuestionData(conjugation);
    expect(split.publicQuestion.metadata).toEqual(conjugation.metadata);
    expect(split.publicQuestion.metadata).not.toBe(conjugation.metadata);
  });

  it("projects only allowlisted fields even if extra runtime fields reach the helper", () => {
    const question = basicQuiz().questions[0];
    const polluted = {
      ...question,
      secret: "private-marker",
      metadata: { category: "articoli", acceptedAnswers: ["private-marker"] },
      options: [{ id: "a", text: "lo", correct: true }, { id: "b", text: "gli" }],
    };
    const { publicQuestion } = splitQuestionData(polluted);
    expect(publicQuestion.metadata).toEqual({ category: "articoli" });
    expect(JSON.stringify(publicQuestion)).not.toMatch(/private-marker|correct|secret/);
  });

  it("preserves script-like text as inert strings and React escapes it", () => {
    const quiz = basicQuiz();
    const script = '<script>globalThis.importExecuted=true</script><img src=x onerror="alert(1)"> ${process.exit()}';
    quiz.questions[0].prompt = script;
    const result = validate(quiz);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const { publicQuestion } = splitQuestionData(result.data.questions[0]);
    const { container } = render(<p>{publicQuestion.prompt}</p>);
    expect(container.textContent).toBe(script);
    expect(container.querySelector("script, img")).toBeNull();
    expect(globalThis).not.toHaveProperty("importExecuted");
  });

  it("does not mutate imports or normalize valid accent/apostrophe variants", () => {
    const quiz: QuizImportV1 = basicQuiz();
    quiz.questions[1] = { ...quiz.questions[1], type: "text-input", acceptedAnswers: ["  È l'amica  ", "è l’amica"] };
    const before = JSON.stringify(quiz);
    expect(validate(quiz)).toMatchObject({ success: true, data: quiz });
    expect(JSON.stringify(quiz)).toBe(before);
  });
});
