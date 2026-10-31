import { PRONOUN_SUBJECTS, type QuestionMetadata } from "./metadata";

export const EXERCISE_FAMILIES = ["conjugation", "pronouns", "grammar", "unclassified"] as const;
export type ExerciseFamily = (typeof EXERCISE_FAMILIES)[number];

/** Same structurally disjoint groups as the existing sampler; no title guessing. */
export function exerciseFamily(metadata?: QuestionMetadata): ExerciseFamily {
  if (metadata?.verb !== undefined && metadata.tense !== undefined) return "conjugation";
  if (metadata?.category !== undefined && Object.hasOwn(PRONOUN_SUBJECTS, metadata.category)) return "pronouns";
  return metadata?.category !== undefined ? "grammar" : "unclassified";
}

// IDs remain the JSON v1 reserved categories; these are presentation dimensions.
export const PRONOUN_DIMENSIONS = {
  "direct-unstressed": { type: "direct", form: "unstressed" },
  "direct-stressed": { type: "direct", form: "stressed" },
  "indirect-unstressed": { type: "indirect", form: "unstressed" },
  "indirect-stressed": { type: "indirect", form: "stressed" },
  "reflexive-unstressed": { type: "reflexive", form: "unstressed" },
  "reflexive-stressed": { type: "reflexive", form: "stressed" },
  ne: { type: "ne", form: "invariant" },
  "reflexive-ne": { type: "reflexive-ne", form: "unstressed" },
} as const;

/** Stable category identity inherited by editions/revisions; never inferred from titles. */
export function primaryCategory(metadata?: QuestionMetadata): string | null {
  const family = exerciseFamily(metadata);
  if (family === "conjugation" || family === "pronouns") return family;
  return family === "grammar" ? `grammar:${metadata!.category}` : null;
}

export function primaryCategoryLabel(category: string): string {
  if (category === "conjugation") return "Coniugazione dei verbi";
  if (category === "pronouns") return "Pronomi personali — forme semplici";
  if (category === "grammar:articoli") return "Articoli";
  return category.startsWith("grammar:") ? category.slice(8) : category;
}
