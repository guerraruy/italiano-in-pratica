export const CONJUGATION_PERSONS = ["io", "tu", "lui/lei", "noi", "voi", "loro"] as const;

export const IMPERATIVE_PERSONS = ["tu", "Lei", "noi", "voi"] as const;
export const ALL_CONJUGATION_PERSONS = [...CONJUGATION_PERSONS, "Lei"] as const;
export const IMPERATIVE_POLARITIES = ["affirmative", "negative"] as const;

// Original v1 subjects with eight-slot minimum coverage; see PRONOUN_SUBJECTS for the full taxonomy.
export const PRONOUN_CATEGORIES = {
  "direct-unstressed": "Pronomi diretti atoni",
  "direct-stressed": "Pronomi diretti tonici",
  "indirect-unstressed": "Pronomi indiretti atoni",
  "indirect-stressed": "Pronomi indiretti tonici",
} as const;

export const PRONOUN_SUBJECTS = {
  ...PRONOUN_CATEGORIES,
  "reflexive-unstressed": "Pronomi riflessivi atoni",
  "reflexive-stressed": "Pronomi riflessivi tonici",
  ne: "Particella ne",
  "reflexive-ne": "Riflessivi + ne",
} as const;

export const LEGACY_PRONOUN_VARIANTS = {
  io: "io",
  tu: "tu",
  lui: "lui",
  lei: "lei",
  noi: "noi",
  voi: "voi",
  "loro-masculine": "loro (maschile)",
  "loro-feminine": "loro (femminile)",
} as const;

export const PRONOUN_VARIANTS = { ...LEGACY_PRONOUN_VARIANTS, loro: "loro" } as const;

export type QuestionMetadata = {
  category?: string;
  subtopic?: string;
  verb?: string;
  tense?: string;
  person?: (typeof ALL_CONJUGATION_PERSONS)[number];
  polarity?: (typeof IMPERATIVE_POLARITIES)[number];
  pronounVariant?: keyof typeof PRONOUN_VARIANTS;
};

export const FILTER_KEYS = ["category", "verb", "tense", "person", "pronounVariant", "subtopic", "polarity"] as const;
