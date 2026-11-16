import "server-only";
import { questionSchemaV1, quizSchemaV1, type ValidationIssue } from "./import-schema";
import { z } from "zod";
import { scalablePublicationIt as t } from "@/lib/strings/scalable-publication-it";

/** Bounded trusted-server validation. Relational coverage is certified in SQL. */
const headerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  quiz: quizSchemaV1.shape.quiz,
  edition: quizSchemaV1.shape.edition,
  primaryCategory: z.string().min(1),
});
const declarationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("definition"), data: z.strictObject({
    filter_key: z.enum(["category", "verb", "tense", "person", "polarity", "pronounVariant", "subtopic"]),
    position: z.number().int().nonnegative(), label: z.string().refine(v => v.trim().length > 0), labels_present: z.boolean(),
  }) }),
  z.strictObject({ kind: z.literal("value"), data: z.strictObject({
    filter_key: z.enum(["category", "verb", "tense", "person", "polarity", "pronounVariant", "subtopic"]),
    position: z.number().int().nonnegative(), value: z.string().refine(v => v.length > 0 && v === v.trim()),
    display_label: z.string().refine(v => v.length > 0 && v === v.trim()).nullable(), label_position: z.number().int().nonnegative().nullable(),
  }) }),
]);
export type CertificationPage = {
  status: "running" | "complete" | "failed";
  step: number;
  phase?: "header" | "declarations" | "questions" | "coverage";
  pageHash?: string;
  items?: Array<{ key: unknown; document: unknown }>;
};

export function validateCertificationPage(page: CertificationPage): ValidationIssue[] {
  if (page.status !== "running") return [];
  if (!page.phase || !page.items || page.items.length > 500 || Buffer.byteLength(JSON.stringify(page), "utf8") > 2 * 1024 * 1024 + 4096) {
    throw new Error(t.invalidPage);
  }
  const errors: ValidationIssue[] = [];
  for (const item of page.items) {
    const value = page.phase === "questions"
      ? (item.document as { document?: unknown } | null)?.document : item.document;
    const schema = page.phase === "header" ? headerSchema : page.phase === "declarations" ? declarationSchema : page.phase === "questions" ? questionSchemaV1 : undefined;
    if (!schema) continue;
    const result = schema.safeParse(value);
    if (result.success) continue;
    for (const issue of result.error.issues) {
      // No authored text, answer value or provider detail is echoed in messages.
      const suffix = issue.path.map(p => typeof p === "number" ? `[${p}]` : `.${String(p)}`).join("");
      errors.push({ path: `${page.phase}[${String(item.key).slice(0, 120)}]${suffix}`.slice(0, 500), message: t.invalidField });
      if (errors.length === 1000) return errors;
    }
  }
  return errors;
}
