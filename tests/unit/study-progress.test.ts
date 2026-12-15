import { describe, it, expect } from "vitest";
import { studyTables } from "@/lib/study/conjugations";
import { clearProgress, recordProgress, rankVerbs, slotKey, studyRows, summarize, validProgress, verbStats, type Progress } from "@/lib/study/progress";
import { studyQuestions } from "@/tests/fixtures/conjugation-study";

const tenses = ["imperativo", "presente", "gerundio", "participio passato"];
const source = studyQuestions(["andare"], tenses);
const published = studyRows([{ verb: "andare", tables: studyTables(source.questions, tenses, source.keys) }]);

describe("study history uses the actual published slots", () => {
  it("uses four persons per imperative polarity, six standard persons and two distinct single forms", () => {
    expect(published).toHaveLength(16);
    const all = recordProgress({}, published.map(row => ({ ...row, answer: row.acceptedAnswers[0] })), published);
    expect(validProgress(all)).toBe(true);
    const scores = verbStats(all);
    const imperative = scores.get("andare")!.tenses.get("imperativo")!;
    expect(imperative.map(row => row.person)).toEqual(["tu", "Lei", "noi", "voi", "tu", "Lei", "noi", "voi"]);
    expect(scores.get("andare")).toMatchObject({ total: 16, correct: 16 });
    expect(verbStats(all, ["gerundio", "participio passato"]).get("andare")).toMatchObject({ total: 2 });
    expect(validProgress({ [slotKey({ ...published[0], person: "io" })]: "1" })).toBe(false);
    expect(validProgress({ [slotKey({ ...published[14], person: "io" })]: "1" })).toBe(false);
  });
  it("retains the last five in order, ignores blanks and rejects unknown or duplicate slots", () => {
    let saved: Progress = {};
    for (const answer of ["vai", "no", "va’", " \u00a0 ", "no", "VAI", "vai"]) {
      saved = recordProgress(saved, [{ ...published[0], answer }], published);
    }
    expect(saved).toEqual({ [slotKey(published[0])]: "01011" });
    expect(summarize("01011").level).toBe(2);
    const item = { ...published[0], answer: "vai" };
    expect(() => recordProgress(saved, [item, item], published)).toThrow();
    expect(() => recordProgress(saved, [{ ...item, person: "io" }], published)).toThrow();
    expect(validProgress({ [slotKey(item)]: "010111" })).toBe(false);
  });
  it("clears both polarities without touching other verbs, tenses or attempts", () => {
    const saved = { [slotKey(published[0])]: "101", [slotKey(published[4])]: "00",
      [slotKey(published[8])]: "1", [slotKey({ ...published[0], verb: "parlare" })]: "11" };
    const next = clearProgress(saved, { verb: "andare", tense: "imperativo" });
    expect(next).toEqual({ [slotKey(published[8])]: "1", [slotKey({ ...published[0], verb: "parlare" })]: "11" });
    expect(clearProgress(next, null)).toEqual({});
    expect(Object.keys(saved)).toHaveLength(4);
  });
  it("uses only recorded outcomes, filters and reverses the order", () => {
    const a = { [slotKey(published[0])]: "1", [slotKey(published[8])]: "0000",
      [slotKey({ ...published[8], verb: "parlare" })]: "11110" };
    const scores = verbStats(a);
    expect(scores.get("andare")).toMatchObject({ level: 1, total: 5, correct: 1 });
    const verbs = ["parlare", "andare", "dormire"];
    expect(rankVerbs(verbs, scores, false)).toEqual(["andare", "parlare"]);
    expect(rankVerbs(verbs, scores, true)).toEqual(["parlare", "andare"]);
    expect(rankVerbs(verbs, verbStats(a, ["imperativo"]), true)).toEqual(["andare"]);
    expect(["1", "00000", "10000", "11000", "11100", "11110", "11111"].map(s => summarize(s).level)).toEqual([5, 0, 1, 1, 2, 3, 4]);
  });
});
