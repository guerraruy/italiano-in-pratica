import "server-only";
import { subtopicIdentifier, UNSUBDIVIDED } from "@/lib/quiz/subtopics";
import { z } from "zod";
import { ALL_CONJUGATION_PERSONS, IMPERATIVE_POLARITIES, PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { EXERCISE_FAMILIES } from "@/lib/quiz/exercise-family";

export const attemptSizeSchema = z.union([z.literal(12), z.literal(24), z.literal(48), z.literal("all")]);

const value = z.string().min(1).refine((s) => s.trim() === s);
const values = <T extends z.ZodType>(schema: T) => z.array(schema).refine((items) => new Set(items).size === items.length);
export const selectionFiltersSchema = z.strictObject({
  family: z.array(z.enum(EXERCISE_FAMILIES)).length(1).optional(),
  category: values(value).optional(),
  subtopic: values(z.union([subtopicIdentifier, z.literal(UNSUBDIVIDED)])).optional(),
  verb: values(value).optional(),
  tense: values(value).optional(),
  polarity: values(z.enum(IMPERATIVE_POLARITIES)).optional(),
  person: values(z.enum(ALL_CONJUGATION_PERSONS)).optional(),
  pronounVariant: values(z.enum(Object.keys(PRONOUN_VARIANTS) as [keyof typeof PRONOUN_VARIANTS, ...Array<keyof typeof PRONOUN_VARIANTS>])).optional(),
});
export const startRequestSchema = z.strictObject({
  editionId: z.uuid(),
  filters: selectionFiltersSchema,
  attemptSize: attemptSizeSchema.optional(),
  expectedRevision: z.uuid().optional(),
  expectedCount: z.number().int().positive().optional(),
  previousEnvelope: z.string().min(1).optional(),
});
