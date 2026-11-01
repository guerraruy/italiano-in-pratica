import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { getGroupWorkingSource } from "@/lib/admin/incremental";
import { ImportError } from "@/lib/admin/import";
import { groupDisplayName } from "@/lib/catalog/catalog";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { CONJUGATION_PERSONS, type QuestionMetadata } from "@/lib/quiz/metadata";
import { getConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { metadataSchemaV1, quizSchemaV1, DEFAULT_IMPORT_LIMITS } from "@/lib/validation/import-schema";
import { coverageIt as t } from "@/lib/strings/coverage-it";

const revisionSchema = z.object({ id: z.uuid(), edition_id: z.uuid(), number: z.number().int().positive(),
  title: z.string(), status: z.enum(["draft", "published"]), updated_at: z.string(), filters: quizSchemaV1.shape.filters });

export async function exportConjugationCoverage(id: string) {
  const { client } = await requireAdmin();
  const source = await getGroupWorkingSource(id);
  if (source.group.category !== "conjugation") throw new ImportError(t.unsupported, 422);
  const { data, error } = await client.from("edition_revisions")
    .select("id,edition_id,number,title,status,updated_at,filters").eq("id", source.revisionId).maybeSingle();
  const parsed = revisionSchema.safeParse(data);
  if (error || !parsed.success) throw new ImportError(t.unavailable, 503);
  const revision = parsed.data;
  if (revision.edition_id !== id || revision.status !== (source.draftId ? "draft" : "published")) throw new ImportError(t.conflict, 409);
  const questions: Array<{ metadata: QuestionMetadata }> = [];
  // This endpoint never queries prompts, options, answer keys, audit or learner rows.
  for (let offset = 0; ; offset += 1000) {
    const { data: rows, error } = await client.from("revision_questions").select("metadata")
      .eq("revision_id", revision.id).order("question_id").range(offset, offset + 999);
    if (error || !rows) throw new ImportError(t.unavailable, 503);
    for (const row of rows) {
      const metadata = metadataSchemaV1.safeParse(row.metadata);
      if (!metadata.success || primaryCategory(metadata.data) !== "conjugation") throw new ImportError(t.unavailable, 503);
      questions.push({ metadata: metadata.data });
    }
    if (questions.length > DEFAULT_IMPORT_LIMITS.maxQuestions) throw new ImportError(t.unavailable, 503);
    if (rows.length < 1000) break;
  }
  if (!questions.length) throw new ImportError(t.unavailable, 503);
  // Same pinned revision throughout pagination; reject app edits, publication,
  // source replacement, rename or a newly competing draft before returning it.
  const current = await getGroupWorkingSource(id);
  const { data: check, error: checkError } = await client.from("edition_revisions")
    .select("updated_at,status").eq("id", revision.id).single();
  if (checkError || !check || check.updated_at !== revision.updated_at || check.status !== revision.status
    || current.revisionId !== revision.id || current.draftId !== source.draftId
    || current.group.updated_at !== source.group.updated_at || current.group.active_revision_id !== source.group.active_revision_id) throw new ImportError(t.conflict, 409);
  const coverage = getConjugationCoverage({ questions, filters: revision.filters });
  // Explicit structural allowlist: no spreading stored revisions/questions.
  return {
    format: "italiano-in-pratica/conjugation-coverage" as const, formatVersion: 1 as const,
    group: { id, name: groupDisplayName({ title: source.group.quizTitle }, { number: source.group.number, title: revision.title, displayName: source.group.display_name }), category: "conjugation" as const },
    sourceRevision: { id: revision.id, number: revision.number, status: revision.status, updatedAt: revision.updated_at },
    paradigm: "personal-six-person" as const, requiredPersons: [...CONJUGATION_PERSONS],
    coverageScope: "observed-and-advertised-combinations" as const,
    advertisedFilters: { verbs: revision.filters.find(f => f.key === "verb")?.values ?? [], tenses: revision.filters.find(f => f.key === "tense")?.values ?? [] },
    verbs: coverage.verbs, tenses: coverage.tenses,
    combinations: coverage.combinations.map(c => ({ verb: c.verb, tense: c.tense, personCounts: c.personCounts,
      coveredPersons: c.coveredPersons, missingPersons: c.missingPersons, questionCount: c.questionCount, complete: c.complete })),
    questionCount: coverage.questionCount, coverageComplete: coverage.complete,
  };
}
