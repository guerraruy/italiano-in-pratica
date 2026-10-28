import "server-only";
import { z } from "zod";
import { CONJUGATION_PERSONS, PRONOUN_VARIANTS } from "@/lib/quiz/metadata";

const value = z.string().min(1).refine((s) => s.trim() === s);
const values = <T extends z.ZodType>(schema: T) => z.array(schema).refine((items) => new Set(items).size === items.length);
export const selectionFiltersSchema = z.strictObject({
  category: values(value).optional(),
  verb: values(value).optional(),
  tense: values(value).optional(),
  person: values(z.enum(CONJUGATION_PERSONS)).optional(),
  pronounVariant: values(z.enum(Object.keys(PRONOUN_VARIANTS) as [keyof typeof PRONOUN_VARIANTS, ...Array<keyof typeof PRONOUN_VARIANTS>])).optional(),
});
export const startRequestSchema = z.strictObject({
  editionId: z.uuid(),
  filters: selectionFiltersSchema,
  previousEnvelope: z.string().min(1).optional(),
});
