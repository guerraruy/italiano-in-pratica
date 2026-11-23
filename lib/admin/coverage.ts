import "server-only";
import { appendFileSync } from "node:fs";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { getScalableContext, scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { getGroupWorkingSource } from "@/lib/admin/incremental";
import { ImportError } from "@/lib/admin/import";
import { groupDisplayName } from "@/lib/catalog/catalog";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { CONJUGATION_PERSONS, IMPERATIVE_PERSONS, type QuestionMetadata } from "@/lib/quiz/metadata";
import { getConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { metadataSchemaV1, quizSchemaV1, DEFAULT_REVISION_LIMITS } from "@/lib/validation/import-schema";
import { coverageIt as t } from "@/lib/strings/coverage-it";

/** Local development diagnostics only: callers pass codes/paths, never stored content. */
export function logCoverageFailure(detail: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "development") return;
  const safe = { operation: "coverage-export", category: "provider-or-validation", stage: typeof detail.stage === "string" && /^[a-z-]{1,60}$/.test(detail.stage) ? detail.stage : "unknown" };
  console.error(JSON.stringify(safe));
  try { appendFileSync(".next/coverage-export-diagnostics.jsonl", JSON.stringify(safe) + "\n", { mode: 0o600 }); }
  catch { /* Diagnostics must not change the HTTP outcome. */ }
}

const revisionSchema = z.object({ id: z.uuid(), edition_id: z.uuid(), number: z.number().int().positive(),
  title: z.string(), status: z.enum(["draft", "published"]), updated_at: z.string(), filters: quizSchemaV1.shape.filters });

export type CoverageSource = "published" | "draft";
async function coverageSource(id: string, selection?: CoverageSource) {
  if (selection !== "published") {
    const source = await getGroupWorkingSource(id);
    if (selection === "draft" && !source.draftId) throw new ImportError(t.noDraft, 409);
    return source;
  }
  const group = await getEditionMetadata(id);
  if (!group.active_revision_id) throw new ImportError(t.noPublished, 409);
  return { group, revisionId: group.active_revision_id, draftId: undefined };
}

export async function exportConjugationCoverage(id: string, selection?: CoverageSource) {
  const { client } = await requireAdmin();
  function unavailable(stage: string, detail?: unknown): never {
    logCoverageFailure({ stage, detail });
    throw new ImportError(t.unavailable, 503);
  }
  const source = await coverageSource(id, selection);
  if (source.group.category !== "conjugation") throw new ImportError(t.unsupported, 422);
  const { data, error } = await client.from("edition_revisions")
    .select("id,edition_id,number,title,status,updated_at,filters").eq("id", source.revisionId).maybeSingle();
  const parsed = revisionSchema.safeParse(data);
  if (error) unavailable("revision-query", { code: error.code });
  if (!parsed.success) unavailable("revision-validation", parsed.error.issues.map(i => ({ code: i.code, path: i.path })));
  const revision = parsed.data;
  if (revision.edition_id !== id || revision.status !== (source.draftId ? "draft" : "published")) throw new ImportError(t.conflict, 409);
  const questions: Array<{ metadata: QuestionMetadata; count?: number }> = [];
  const context = await getScalableContext(revision.id);
  let filters = revision.filters;
  if (context) {
    if (context.generation === null || (context.backend === "versions" && context.copyState !== "complete")) throw new ImportError(t.conflict, 409);
    async function pages(kind: "values" | "coverage", key?: string) {
      const items: unknown[] = [];
      let cursor: string | null = null;
      do {
        const page = await scalableAdminOperation("metadata", { revisionId: revision.id, generation: context!.generation, kind, ...(key ? { key } : {}), cursor }) as { items: unknown[]; generation: number; cursor: string | null };
        if (page.generation !== context!.generation) throw new ImportError(t.conflict, 409);
        items.push(...page.items); cursor = page.cursor;
      } while (cursor);
      return items;
    }
    filters = [];
    for (const key of ["verb", "tense"] as const) {
      const values = z.array(z.object({ value: z.string() })).parse(await pages("values", key));
      if (values.length) filters.push({ key, label: key === "verb" ? "Verbo" : "Tempo verbale", values: values.map(v => v.value) });
    }
    const blocks = z.array(z.object({ block: z.tuple([z.string(), z.string(), z.enum(["affirmative", "negative"]).nullable()]),
      counts: z.record(z.string(), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)), required: z.array(z.string()) })).parse(await pages("coverage"));
    for (const { block: [verb, tense, polarity], counts } of blocks) {
      for (const [person, count] of Object.entries(counts)) {
        if (!count) continue;
        const metadata = metadataSchemaV1.parse({ verb, tense, ...(polarity ? { polarity } : {}), ...(person === "single" ? {} : { person }) });
        questions.push({ metadata, count });
      }
    }
    if (questions.reduce((total, question) => total + (question.count ?? 1), 0) !== context.questionCount) throw new ImportError(t.conflict, 409);
  } else {
    // This endpoint never queries prompts, options, answer keys, audit or learner rows.
    for (let offset = 0; ; offset += 1000) {
      const { data: rows, error } = await client.from("revision_questions").select("metadata")
        .eq("revision_id", revision.id).order("question_id").range(offset, offset + 999);
      if (error || !rows) unavailable("question-metadata-query", { code: error?.code });
      for (const row of rows) {
        const metadata = metadataSchemaV1.safeParse(row.metadata);
        if (!metadata.success) unavailable("question-metadata-validation", metadata.error.issues.map(i => ({ code: i.code, path: i.path })));
        if (primaryCategory(metadata.data) !== "conjugation") unavailable("question-category");
        questions.push({ metadata: metadata.data });
      }
      if (questions.length > DEFAULT_REVISION_LIMITS.maxQuestions) unavailable("question-limit");
      if (rows.length < 1000) break;
    }
  }
  if (!questions.length) unavailable("empty-source");
  // Same pinned revision throughout pagination; reject app edits, publication,
  // source replacement or rename (and competing drafts for working/draft selection).
  const current = await coverageSource(id, selection);
  const { data: check, error: checkError } = await client.from("edition_revisions")
    .select("updated_at,status").eq("id", revision.id).single();
  if (checkError || !check || check.updated_at !== revision.updated_at || check.status !== revision.status
    || current.revisionId !== revision.id || current.draftId !== source.draftId
    || current.group.updated_at !== source.group.updated_at || current.group.active_revision_id !== source.group.active_revision_id) throw new ImportError(t.conflict, 409);
  if (context) {
    const latest = await getScalableContext(revision.id);
    if (!latest || latest.generation !== context.generation || latest.status !== context.status || (latest.backend === "versions" && latest.copyState !== "complete")) throw new ImportError(t.conflict, 409);
  }
  const coverage = getConjugationCoverage({ questions, filters });
  // Explicit structural allowlist: no spreading stored revisions/questions.
  return {
    format: "italiano-in-pratica/conjugation-coverage" as const, formatVersion: 1 as const,
    group: { id, name: groupDisplayName({ title: source.group.quizTitle }, { number: source.group.number, title: revision.title, displayName: source.group.display_name }), category: "conjugation" as const },
    sourceRevision: { id: revision.id, number: revision.number, status: revision.status, updatedAt: revision.updated_at },
    paradigm: coverage.combinations.every(c => c.paradigm === "personal-six-person") ? "personal-six-person" as const : coverage.combinations.every(c => c.paradigm === "impersonal-single-form") ? "impersonal-single-form" as const : coverage.combinations.every(c => c.paradigm === "imperative-four-person") ? "imperative-four-person" as const : "mixed" as const, requiredPersons: coverage.combinations.some(c => c.paradigm === "personal-six-person") ? [...CONJUGATION_PERSONS, ...(coverage.combinations.some(c => c.paradigm === "imperative-four-person") ? ["Lei"] : [])] : coverage.combinations.some(c => c.paradigm === "imperative-four-person") ? [...IMPERATIVE_PERSONS] : [],
    coverageScope: "observed-and-advertised-combinations" as const,
    advertisedFilters: { verbs: filters.find(f => f.key === "verb")?.values ?? [], tenses: filters.find(f => f.key === "tense")?.values ?? [] },
    verbs: coverage.verbs, tenses: coverage.tenses,
    combinations: coverage.combinations.map(c => ({ verb: c.verb, tense: c.tense, ...(c.polarity ? { polarity: c.polarity } : {}), ...(c.paradigm !== "personal-six-person" ? { paradigm: c.paradigm, requiredCount: c.requiredCount } : {}), personCounts: c.personCounts,
      coveredPersons: c.coveredPersons, missingPersons: c.missingPersons, questionCount: c.questionCount, complete: c.complete })),
    questionCount: coverage.questionCount, coverageComplete: coverage.complete,
  };
}
