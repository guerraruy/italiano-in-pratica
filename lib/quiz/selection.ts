import { supportsIndependentSize } from "./independent-size";
import { ATTEMPT_SIZES } from "./attempt-size";
import { subtopicValue } from "./subtopics";
import { sampleCombinationCounts, sampleWholeCombinations, type AttemptSize } from "./attempt-size";
import { conjugationParadigm, conjugationPolarities, supportsConjugation, conjugationKey } from "./conjugation-paradigm";
import { FILTER_KEYS, PRONOUN_CATEGORIES, LEGACY_PRONOUN_VARIANTS, type QuestionMetadata } from "./metadata";
import type { PublicQuestion } from "./public-question";
import { randomIndex, shuffle, type RandomSource } from "./random";

export type QuestionFilters = {
  readonly [Key in keyof QuestionMetadata]?: readonly NonNullable<QuestionMetadata[Key]>[];
};
export type QuestionSelection = "one-per-slot" | "all-questions";
export type ShuffleSettings = { shuffleQuestions: boolean; shuffleOptions: boolean; questionSelection?: QuestionSelection };

/** AND across dimensions, OR within a dimension. Omitted = unrestricted; [] = none.
 * Questions must already satisfy JSON v1 structural validation, with unique IDs.
 */
export function filterQuestions(questions: readonly PublicQuestion[], filters: QuestionFilters = {}): PublicQuestion[] {
  return questions.filter((question) => FILTER_KEYS.every((key) => {
    const values: readonly string[] | undefined = filters[key];
    const value = key === "subtopic" ? subtopicValue(question.metadata) : question.metadata?.[key];
    if (key === "polarity" && question.metadata?.tense !== "imperativo") return values === undefined || values.length > 0;
    return values === undefined || (value !== undefined && values.includes(value));
  }));
}

function clonePublicQuestion(question: PublicQuestion): PublicQuestion {
  // Allowlist even if a caller accidentally supplies a full imported question.
  const base = {
    id: question.id,
    prompt: question.prompt,
    ...(question.metadata ? { metadata: Object.fromEntries(
      FILTER_KEYS.flatMap((key) => question.metadata?.[key] === undefined ? [] : [[key, question.metadata[key]]]),
    ) as QuestionMetadata } : {}),
  };
  return question.type === "multiple-choice"
    ? { ...base, type: question.type, options: question.options.map(({ id, text }) => ({ id, text })) }
    : { ...base, type: question.type };
}

/** Fresh selection on every call. No revision, session or persistence concerns here.
 * Mixed pools are disjoint: conjugations by verb/tense, reserved pronouns by
 * category, and all remaining questions retained exactly once.
 */
export function selectQuestions(
  questions: readonly PublicQuestion[],
  filters: QuestionFilters,
  settings: ShuffleSettings,
  { random = Math.random, previousQuestionIds = [], attemptSize = "all" }: {
    random?: RandomSource;
    previousQuestionIds?: readonly string[];
    attemptSize?: AttemptSize;
  } = {},
): PublicQuestion[] {
  if (!ATTEMPT_SIZES.includes(attemptSize)) throw new Error("Numero di domande non valido.");
  const independent = supportsIndependentSize(questions.map(q => q.metadata), settings.questionSelection);
  const policy = settings.questionSelection ?? "one-per-slot";
  if (policy !== "one-per-slot" && policy !== "all-questions") throw new Error("Selezione delle domande non supportata.");
  for (const key of Object.keys(filters)) {
    if (!FILTER_KEYS.some((allowed) => allowed === key)) throw new Error("Filtro non supportato.");
  }
  if (filters.subtopic !== undefined && (!questions.some(q => q.metadata?.subtopic !== undefined)
    || questions.some(q => q.metadata?.verb !== undefined || (q.metadata?.category && Object.hasOwn(PRONOUN_CATEGORIES, q.metadata.category))))) {
    throw new Error("I sottoargomenti non sono disponibili per questa raccolta.");
  }
  for (const key of FILTER_KEYS) {
    const values = filters[key];
    if (values?.some((value) => !questions.some((question) => (key === "subtopic" ? subtopicValue(question.metadata) : question.metadata?.[key]) === value))) {
      throw new Error("Il filtro contiene un valore non disponibile nella raccolta.");
    }
  }
  if (filters.polarity !== undefined && questions.some(q => !q.metadata?.verb || !q.metadata.tense)) throw new Error("La polarità è disponibile solo per le coniugazioni.");
  const eligible = filterQuestions(questions, filters);
  if (eligible.length === 0) throw new Error("Nessuna domanda disponibile per i filtri selezionati.");

  const conjugations = new Map<string, PublicQuestion[]>();
  const pronouns = new Map<string, PublicQuestion[]>();
  const selected: PublicQuestion[] = [];
  const groupKey = conjugationKey;
  for (const question of eligible) {
    const metadata = question.metadata;
    let group: PublicQuestion[];
    if (metadata?.verb !== undefined && metadata.tense !== undefined) {
      const key = groupKey(metadata.verb, metadata.tense, metadata.polarity);
      group = conjugations.get(key) ?? [];
      conjugations.set(key, group);
    } else if (policy === "one-per-slot" && metadata?.category !== undefined && Object.hasOwn(PRONOUN_CATEGORIES, metadata.category)) {
      group = pronouns.get(metadata.category) ?? [];
      pronouns.set(metadata.category, group);
    } else {
      selected.push(question);
      continue;
    }
    group.push(question);
  }

  // Explicit verb/tense selections also require wholly absent combinations.
  if (filters.verb !== undefined || filters.tense !== undefined) {
    const verbs = filters.verb ?? [...new Set(eligible.flatMap((q) => q.metadata?.verb === undefined ? [] : [q.metadata.verb]))];
    const tenses = filters.tense ?? [...new Set(eligible.flatMap((q) => q.metadata?.tense === undefined ? [] : [q.metadata.tense]))];
    for (const verb of verbs) for (const tense of tenses) {
      if (!supportsConjugation(verb, tense)) continue;
      for (const polarity of conjugationPolarities(tense, filters.polarity)) if (!conjugations.has(groupKey(verb, tense, polarity))) throw new Error(`La combinazione «${verb} / ${tense}» non è completa.`);
    }
  }
  // A selected reserved category must not disappear behind another filter.
  for (const category of filters.category ?? []) {
    if (policy === "one-per-slot" && Object.hasOwn(PRONOUN_CATEGORIES, category) && !pronouns.has(category)) {
      throw new Error(`La categoria «${category}» non è completa per i filtri selezionati.`);
    }
  }
  const sampleSlots = (group: PublicQuestion[], key: "person" | "pronounVariant", slots: readonly string[]) => {
    for (const slot of slots) {
      const pool = group.filter((question) => question.metadata?.[key] === slot);
      if (pool.length === 0) throw new Error(`La selezione non è completa: manca una domanda per «${slot}».`);
      selected.push(pool[randomIndex(pool.length, random)]);
    }
  };
  for (const group of conjugations.values()) {
    const metadata = group[0].metadata!;
    const paradigm = conjugationParadigm(metadata.tense!);
    if (paradigm.id === "imperative-four-person" && (!supportsConjugation(metadata.verb!, metadata.tense!)
      || !metadata.polarity || group.some(q => !(paradigm.persons as readonly string[]).includes(q.metadata?.person ?? "")))) {
      throw new Error("Metadati dell’imperativo non validi.");
    }
    if (paradigm.id === "impersonal-single-form") {
      if (group.length !== 1 || group[0].metadata?.person !== undefined) throw new Error("La forma impersonale richiede esattamente una domanda senza persona.");
      selected.push(group[0]);
    } else sampleSlots(group, "person", paradigm.persons);
  }
  for (const group of pronouns.values()) sampleSlots(group, "pronounVariant", Object.keys(LEGACY_PRONOUN_VARIANTS));

  let bounded = selected;
  if (attemptSize !== "all" && independent) {
    // Fisher–Yates then take k is uniform without replacement. If question
    // shuffling is disabled, retain source order within the randomly chosen set.
    const ids = new Set(shuffle(selected, random).slice(0, attemptSize).map(q => q.id));
    bounded = selected.filter(q => ids.has(q.id));
  } else if (attemptSize !== "all") {
    // Validate the entire filtered coverage above before narrowing. No incomplete
    // or wholly absent pair may disappear behind a shorter requested size.
    if (conjugations.size === 0 || pronouns.size > 0 || selected.some(q => !q.metadata?.verb || !q.metadata.tense)) {
      throw new Error("La durata è disponibile solo per le coniugazioni.");
    }
    const blocks = [...conjugations].map(([key, group]) => ({ key, size: conjugationParadigm(group[0].metadata!.tense!).requiredCount }));
    if (blocks.some(b => b.size === 4)) {
      const pairs = new Set(sampleWholeCombinations(shuffle(blocks, random), attemptSize, random).map(b => b.key));
      bounded = selected.filter(q => pairs.has(groupKey(q.metadata!.verb!, q.metadata!.tense!, q.metadata!.polarity)));
    } else {
      const personal: string[] = [], impersonal: string[] = [];
      for (const [key, group] of conjugations) {
        (conjugationParadigm(group[0].metadata!.tense!).requiredCount === 6 ? personal : impersonal).push(key);
      }
      const counts = sampleCombinationCounts(personal.length, impersonal.length, attemptSize, random);
      const pairs = new Set([...shuffle(personal, random).slice(0, counts.personal), ...shuffle(impersonal, random).slice(0, counts.impersonal)]);
      bounded = selected.filter(q => pairs.has(groupKey(q.metadata!.verb!, q.metadata!.tense!, q.metadata!.polarity)));
    }
    if (bounded.length !== attemptSize) throw new Error("Numero di domande non disponibile.");
  }
  return orderSelectedQuestions(bounded, settings, random, previousQuestionIds);
}

/** Ordering only: SQL-selected items have already passed full-pool coverage. */
export function orderSelectedQuestions(bounded: readonly PublicQuestion[], settings: ShuffleSettings, random: RandomSource = Math.random, previousQuestionIds: readonly string[] = []) {
  const ordered = settings.shuffleQuestions ? shuffle(bounded, random) : [...bounded];
  if (settings.shuffleQuestions && ordered.length > 1 && ordered.length === previousQuestionIds.length
    && ordered.every((question, index) => question.id === previousQuestionIds[index])) {
    // Bounded fallback: a constant injected source cannot cause an infinite retry.
    [ordered[0], ordered[1]] = [ordered[1], ordered[0]];
  }
  return ordered.map((question) => {
    const copy = clonePublicQuestion(question);
    if (copy.type === "multiple-choice" && settings.shuffleOptions) copy.options = shuffle(copy.options, random);
    return copy;
  });
}
