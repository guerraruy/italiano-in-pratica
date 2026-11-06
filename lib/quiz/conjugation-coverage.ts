import { conjugationParadigm } from "./conjugation-paradigm";
import { CONJUGATION_PERSONS, type QuestionMetadata } from "@/lib/quiz/metadata";

type CoverageInput = {
  questions: ReadonlyArray<{ metadata?: QuestionMetadata }>;
  filters: ReadonlyArray<{ key: string; values: readonly string[] }>;
};
export type ConjugationPerson = typeof CONJUGATION_PERSONS[number];
const pairKey = (verb: string, tense: string) => JSON.stringify([verb, tense]);

/** Exactly the validator's observed pairs plus advertised verb × tense pairs.
 * Omitted, unadvertised pairs have zero questions, but do not acquire new
 * publication requirements merely because this structural report exists. */
export function getConjugationCoverage(input: CoverageInput) {
  const groups = new Map<string, { verb: string; tense: string; path: (string | number)[] }>();
  const counts = new Map<string, Record<ConjugationPerson, number>>();
  const totals = new Map<string, number>();
  const observedVerbs = new Set<string>(), observedTenses = new Set<string>();
  let questionCount = 0;
  input.questions.forEach(({ metadata }, index) => {
    if (!metadata?.verb || !metadata.tense) return;
    const { verb, tense } = metadata;
    const key = pairKey(verb, tense);
    groups.set(key, { verb, tense, path: ["questions", index, "metadata", conjugationParadigm(tense).id === "impersonal-single-form" ? "tense" : "person"] });
    observedVerbs.add(verb); observedTenses.add(tense); questionCount++;
    totals.set(key, (totals.get(key) ?? 0) + 1);
    const slots = counts.get(key) ?? { io: 0, tu: 0, "lui/lei": 0, noi: 0, voi: 0, loro: 0 };
    if (metadata.person) slots[metadata.person]++;
    counts.set(key, slots);
  });
  const verbs = input.filters.find(f => f.key === "verb");
  const tenses = input.filters.find(f => f.key === "tense");
  verbs?.values.forEach((verb, index) => tenses?.values.forEach(tense => {
    groups.set(pairKey(verb, tense), { verb, tense, path: ["filters", input.filters.indexOf(verbs), "values", index] });
  }));
  const combinations = [...groups.values()].map(group => {
    const personCounts = counts.get(pairKey(group.verb, group.tense)) ?? { io: 0, tu: 0, "lui/lei": 0, noi: 0, voi: 0, loro: 0 };
    const { id: paradigm, persons, requiredCount } = conjugationParadigm(group.tense);
    const questionCount = totals.get(pairKey(group.verb, group.tense)) ?? 0;
    const missingPersons = persons.filter(person => personCounts[person] === 0);
    return { ...group, paradigm, requiredCount, personCounts, coveredPersons: persons.filter(person => personCounts[person] > 0), missingPersons,
      questionCount, complete: paradigm === "impersonal-single-form" ? questionCount === 1 : missingPersons.length === 0 };
  });
  return { verbs: [...new Set([...(verbs?.values ?? []), ...observedVerbs])], tenses: [...new Set([...(tenses?.values ?? []), ...observedTenses])],
    combinations, questionCount, complete: combinations.length > 0 && combinations.every(c => c.complete) };
}

export function compareConjugationCoverage(before: CoverageInput, after: CoverageInput) {
  const original = getConjugationCoverage(before), merged = getConjugationCoverage(after);
  const existing = new Map(original.combinations.map(c => [pairKey(c.verb, c.tense), c]));
  return { beforeQuestionCount: original.questionCount, afterQuestionCount: merged.questionCount, complete: merged.complete,
    completeCombinations: merged.combinations.filter(c => c.complete).length,
    incompleteCombinations: merged.combinations.filter(c => !c.complete).length,
    combinations: merged.combinations.map(c => {
      const old = existing.get(pairKey(c.verb, c.tense));
      return { verb: c.verb, tense: c.tense, paradigm: c.paradigm, requiredCount: c.requiredCount, beforeQuestionCount: old?.questionCount ?? 0, afterQuestionCount: c.questionCount,
        origin: (old?.questionCount ? "existing" : c.questionCount ? "added" : "missing") as "existing" | "added" | "missing",
        persons: conjugationParadigm(c.tense).persons.map(person => ({ person, before: old?.personCounts[person] ?? 0, after: c.personCounts[person] })),
        missingPersons: c.missingPersons, complete: c.complete };
    }) };
}
export type ConjugationCoverageComparison = ReturnType<typeof compareConjugationCoverage>;
