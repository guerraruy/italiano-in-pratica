import { conjugationParadigm, conjugationPolarities, supportsConjugation, conjugationKey } from "./conjugation-paradigm";
import { ALL_CONJUGATION_PERSONS, type QuestionMetadata } from "@/lib/quiz/metadata";

type CoverageInput = {
  // A structural aggregate may carry a trusted slot count instead of duplicating metadata.
  questions: ReadonlyArray<{ metadata?: QuestionMetadata; count?: number }>;
  filters: ReadonlyArray<{ key: string; values: readonly string[] }>;
};
export type ConjugationPerson = typeof ALL_CONJUGATION_PERSONS[number];
const pairKey = conjugationKey;
// Keep the legacy six-key impersonal report; imperative reports expose only
// their actual four persons. Selection/completeness use the paradigm's slots.
function emptyPersonCounts(tense: string): Partial<Record<ConjugationPerson, number>> {
  const paradigm = conjugationParadigm(tense);
  const persons = paradigm.id === "impersonal-single-form" ? conjugationParadigm("presente").persons : paradigm.persons;
  return Object.fromEntries(persons.map(person => [person, 0]));
}

/** Exactly the validator's observed pairs plus advertised verb × tense pairs.
 * Omitted, unadvertised pairs have zero questions, but do not acquire new
 * publication requirements merely because this structural report exists. */
export function getConjugationCoverage(input: CoverageInput) {
  const groups = new Map<string, { verb: string; tense: string; polarity?: QuestionMetadata["polarity"]; path: (string | number)[] }>();
  const counts = new Map<string, Partial<Record<ConjugationPerson, number>>>();
  const totals = new Map<string, number>();
  const observedVerbs = new Set<string>(), observedTenses = new Set<string>();
  let questionCount = 0;
  input.questions.forEach(({ metadata, count = 1 }, index) => {
    if (!metadata?.verb || !metadata.tense) return;
    const { verb, tense, polarity } = metadata;
    const key = pairKey(verb, tense, polarity);
    groups.set(key, { verb, tense, ...(polarity ? { polarity } : {}), path: ["questions", index, "metadata", conjugationParadigm(tense).id === "impersonal-single-form" ? "tense" : "person"] });
    observedVerbs.add(verb); observedTenses.add(tense); questionCount += count;
    totals.set(key, (totals.get(key) ?? 0) + count);
    const slots = counts.get(key) ?? emptyPersonCounts(tense);
    if (metadata.person) slots[metadata.person] = (slots[metadata.person] ?? 0) + count;
    counts.set(key, slots);
  });
  const verbs = input.filters.find(f => f.key === "verb");
  const tenses = input.filters.find(f => f.key === "tense");
  verbs?.values.forEach((verb, index) => tenses?.values.forEach(tense => {
    if (!supportsConjugation(verb, tense)) return;
    for (const polarity of conjugationPolarities(tense)) groups.set(pairKey(verb, tense, polarity), { verb, tense, ...(polarity ? { polarity } : {}), path: ["filters", input.filters.indexOf(verbs), "values", index] });
  }));
  const combinations = [...groups.values()].map(group => {
    const personCounts = counts.get(pairKey(group.verb, group.tense, group.polarity)) ?? emptyPersonCounts(group.tense);
    const { id: paradigm, persons, requiredCount } = conjugationParadigm(group.tense);
    const questionCount = totals.get(pairKey(group.verb, group.tense, group.polarity)) ?? 0;
    const missingPersons = persons.filter(person => (personCounts[person] ?? 0) === 0);
    return { ...group, paradigm, requiredCount, personCounts, coveredPersons: persons.filter(person => (personCounts[person] ?? 0) > 0), missingPersons,
      questionCount, complete: paradigm === "impersonal-single-form" ? questionCount === 1 : missingPersons.length === 0 };
  });
  return { verbs: [...new Set([...(verbs?.values ?? []), ...observedVerbs])], tenses: [...new Set([...(tenses?.values ?? []), ...observedTenses])],
    combinations, questionCount, complete: combinations.length > 0 && combinations.every(c => c.complete) };
}

export function compareConjugationCoverage(before: CoverageInput, after: CoverageInput) {
  const original = getConjugationCoverage(before), merged = getConjugationCoverage(after);
  const existing = new Map(original.combinations.map(c => [pairKey(c.verb, c.tense, c.polarity), c]));
  return { beforeQuestionCount: original.questionCount, afterQuestionCount: merged.questionCount, complete: merged.complete,
    completeCombinations: merged.combinations.filter(c => c.complete).length,
    incompleteCombinations: merged.combinations.filter(c => !c.complete).length,
    combinations: merged.combinations.map(c => {
      const old = existing.get(pairKey(c.verb, c.tense, c.polarity));
      return { verb: c.verb, tense: c.tense, ...(c.polarity ? { polarity: c.polarity } : {}), paradigm: c.paradigm, requiredCount: c.requiredCount, beforeQuestionCount: old?.questionCount ?? 0, afterQuestionCount: c.questionCount,
        origin: (old?.questionCount ? "existing" : c.questionCount ? "added" : "missing") as "existing" | "added" | "missing",
        persons: conjugationParadigm(c.tense).persons.map(person => ({ person, before: old?.personCounts[person] ?? 0, after: c.personCounts[person] ?? 0 })),
        missingPersons: c.missingPersons, complete: c.complete };
    }) };
}
export type ConjugationCoverageComparison = ReturnType<typeof compareConjugationCoverage>;
