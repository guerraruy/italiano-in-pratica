export const CONJUGATION_PERSONS = ["io", "tu", "lui/lei", "noi", "voi", "loro"] as const;

export const PRONOUN_CATEGORIES = {
  "direct-unstressed": "Pronomi diretti atoni",
  "direct-stressed": "Pronomi diretti tonici",
  "indirect-unstressed": "Pronomi indiretti atoni",
  "indirect-stressed": "Pronomi indiretti tonici",
} as const;

export const PRONOUN_VARIANTS = {
  io: "io",
  tu: "tu",
  lui: "lui",
  lei: "lei",
  noi: "noi",
  voi: "voi",
  "loro-masculine": "loro (maschile)",
  "loro-feminine": "loro (femminile)",
} as const;

export type QuestionMetadata = {
  category?: string;
  verb?: string;
  tense?: string;
  person?: (typeof CONJUGATION_PERSONS)[number];
  pronounVariant?: keyof typeof PRONOUN_VARIANTS;
};

export const FILTER_KEYS = ["category", "verb", "tense", "person", "pronounVariant"] as const;
