import "server-only";
import { selectiveStudy } from "@/lib/question-storage/study";
import { RetrievalError } from "@/lib/question-storage/retrieval";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";
import { createGradingClient } from "@/lib/supabase/grading";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { studyIt as t } from "@/lib/strings/study-it";
import { studyTables, type StudyData, type StudyQuestion } from "./conjugations";

// This is a deliberately fixed educational exception, never a client selector.
export const STUDY_EDITION_ID = "30000000-0000-4000-8000-000000000001";
const label = z.string().min(1).max(200);
export const studySelectionSchema = z.strictObject({
  verb: label.optional(), tenses: z.array(label).max(24).default([]),
}).refine(value => value.verb || value.tenses.length === 0)
  .refine(value => new Set(value.tenses).size === value.tenses.length);
const filtersSchema = z.array(z.object({ key: z.string(), values: z.array(label) }));
const questionsSchema = z.array(z.object({ question_id: z.string(), type: z.literal("text-input"), metadata: z.object({
  verb: label, tense: label, person: label.optional(), polarity: z.enum(["affirmative", "negative"]).optional(),
}) }));
const keysSchema = z.array(z.object({ questionId: z.string(), type: z.literal("text-input"), acceptedAnswers: z.array(z.string().refine(answer => normalizeAnswer(answer) !== "")).min(1) }));
export class StudyError extends Error {
  constructor(message: string = t.unavailable, public status = 503) { super(message); }
}

/** No writes, user lookup, attempts or client-supplied content identifiers. The
 * existing service-only RPC returns extra fields internally; none are forwarded. */
export async function readConjugationStudy(client: Awaited<ReturnType<typeof createClient>>, input: unknown,
  keyFactory = createGradingClient): Promise<StudyData> {
  const parsed = studySelectionSchema.safeParse(input);
  if (!parsed.success) throw new StudyError(t.invalid, 400);
  const { verb, tenses: requested } = parsed.data;
  try { const selected = await selectiveStudy(client, verb, requested, keyFactory); if (selected) return selected; }
  catch(error) { if(error instanceof RetrievalError) throw new StudyError(error.message,error.status); throw error; }
  const { data: edition, error } = await client.from("quiz_editions")
    .select("id,active_revision_id,quizzes!inner(primary_category)").eq("id", STUDY_EDITION_ID)
    .eq("visibility", "published").eq("quizzes.primary_category", "conjugation").maybeSingle();
  if (error) throw new StudyError();
  if (!edition?.active_revision_id) throw new StudyError(t.unavailable, 404);
  const { data: revision, error: revisionError } = await client.from("published_revisions")
    .select("id,schema_version,filters").eq("id", edition.active_revision_id).eq("edition_id", STUDY_EDITION_ID).maybeSingle();
  if (revisionError) throw new StudyError();
  if (!revision || revision.schema_version !== 1) throw new StudyError(t.unavailable, 404);
  const filters = filtersSchema.safeParse(revision.filters);
  if (!filters.success) throw new StudyError();
  const verbs = [...new Set(filters.data.find(filter => filter.key === "verb")?.values ?? [])].sort((a, b) => a.localeCompare(b, "it"));
  const declaredTenses = filters.data.find(filter => filter.key === "tense")?.values ?? [];
  if (verb && !verbs.includes(verb) || requested.some(tense => !declaredTenses.includes(tense))) throw new StudyError(t.invalid, 400);
  const questions: StudyQuestion[] = [];
  if (verb) for (let offset = 0; ; offset += 1000) {
    let query = client.from("revision_questions").select("question_id,type,metadata")
      .eq("revision_id", revision.id).eq("type", "text-input").eq("metadata->>verb", verb).order("position").range(offset, offset + 999);
    if (requested.length) query = query.in("metadata->>tense", requested);
    const { data, error: questionError } = await query;
    const rows = questionsSchema.safeParse(data);
    if (questionError || !rows.success || questions.length + rows.data.length > 6000) throw new StudyError();
    if (rows.data.some(q => q.metadata.verb !== verb || requested.length && !requested.includes(q.metadata.tense))) throw new StudyError();
    questions.push(...rows.data);
    if (rows.data.length < 1000) break;
  }
  const complete = studyTables(questions, requested.length ? requested : declaredTenses);
  const available = (requested.length ? requested : declaredTenses).filter(tense =>
    complete.filter(table => table.tense === tense).length === (tense === "imperativo" ? 2 : 1));
  if (requested.some(tense => !available.includes(tense))) throw new StudyError(t.invalid, 400);
  let tables: StudyData["tables"] = [];
  if (requested.length) {
    const ids = questions.map(q => q.question_id);
    if (new Set(ids).size !== ids.length) throw new StudyError();
    const { data, error: keyError } = await keyFactory().rpc("get_attempt_grading_items", {
      pinned_edition: STUDY_EDITION_ID, pinned_revision: revision.id, selected_questions: ids,
    });
    const keys = keysSchema.safeParse(data);
    if (keyError || !keys.success || keys.data.length !== ids.length || keys.data.some((key, index) => key.questionId !== ids[index])) throw new StudyError();
    tables = studyTables(questions, requested, new Map(keys.data.map(key => [key.questionId, key.acceptedAnswers])));
  }
  // Prevent a stale/draft read even for admin sessions or publication races.
  const { data: current, error: currentError } = await client.from("quiz_editions").select("id")
    .eq("id", STUDY_EDITION_ID).eq("visibility", "published").eq("active_revision_id", revision.id).maybeSingle();
  if (currentError) throw new StudyError();
  if (!current) throw new StudyError(t.unavailable, 409);
  return { verbs, verb: verb ?? null, tenses: available, tables };
}
