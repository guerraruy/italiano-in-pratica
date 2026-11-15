import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import { selectAttemptQuestions } from "./selection";
import { issueAttempt, verifyAttempt } from "./envelope";
import { AttemptError, attemptMessages } from "./errors";
import { selectedAttempt, RetrievalError } from "@/lib/question-storage/retrieval";
import { orderSelectedQuestions } from "@/lib/quiz/selection";
import { startRequestSchema } from "./validation";

/** Public-key/RLS reads only. Explicit edition/revision checks also constrain admin
 * sessions, whose database policies otherwise allow reading unpublished content.
 */
export async function startAttempt(client: Awaited<ReturnType<typeof createClient>>, input: unknown, session: string, learnerId?: string) {
  const parsed = startRequestSchema.safeParse(input);
  if (!parsed.success) throw new AttemptError(attemptMessages.invalid);
  const { editionId, filters, previousEnvelope, attemptSize, expectedCount, expectedRevision } = parsed.data;
  const previous = previousEnvelope ? verifyAttempt(previousEnvelope, session) : undefined;
  if (previous && (previous.editionId !== editionId || (previous.attemptSize ?? "all") !== (attemptSize ?? "all") || Object.keys({ ...previous.filters, ...filters }).some((key) => {
    const dimension = key as keyof typeof filters;
    const before: readonly string[] = previous.filters[dimension] ?? [];
    const after: readonly string[] = filters[dimension] ?? [];
    return before.length !== after.length || before.some((value) => !after.includes(value));
  }))) throw new AttemptError(attemptMessages.invalid);
  const serviceError = () => new AttemptError(attemptMessages.service, 503);
  const unavailable = () => new AttemptError(attemptMessages.unavailable, 404);
  const { data: edition, error } = await client.from("quiz_editions")
    .select("id,number,active_revision_id").eq("id", editionId).eq("visibility", "published").maybeSingle();
  if (error) throw serviceError();
  if (!edition) throw unavailable();
  const { data: revision, error: revisionError } = await client.from("published_revisions")
    .select("id,title,settings,schema_version").eq("id", edition.active_revision_id).eq("edition_id", edition.id).maybeSingle();
  if (revisionError) throw serviceError();
  if (!revision) throw unavailable();
  if (revision.schema_version !== 1 || revision.settings?.shuffleQuestions !== true
    || typeof revision.settings.shuffleOptions !== "boolean" || revision.settings.correctionMode !== "after-submit"
    || (revision.settings.questionSelection !== undefined && !["one-per-slot", "all-questions"].includes(revision.settings.questionSelection))) throw serviceError();

  // A missing migration is explicit pre-rollout legacy compatibility only.
  // No missing/unready version reference can select this fallback.
  let selective;
  try { selective = await selectedAttempt({ editionId, filters, attemptSize, expectedCount, expectedRevision }); }
  catch (error) { if (error instanceof RetrievalError) throw new AttemptError(error.message, error.status); throw error; }
  if (selective) {
    const selected = orderSelectedQuestions(selective.questions, selective.settings, Math.random, previous?.items.map(item => item.questionId));
    const { envelope, context } = issueAttempt(editionId, selective.revisionId, filters, selected, session, undefined, learnerId, attemptSize);
    if (Buffer.byteLength(JSON.stringify({ editionId, filters, previousEnvelope: envelope, attemptSize, expectedCount: selected.length })) > 64 * 1024) throw new AttemptError(attemptMessages.invalid, 413);
    return { ...(attemptSize !== undefined ? { attemptSize } : {}), envelope, attemptId: context.attemptId, edition: selective.edition, revisionId: selective.revisionId, filters: context.filters, createdAt: context.createdAt, expiresAt: context.expiresAt, questions: selected };
  }
  const questions: PublicQuestion[] = [];
  // Fetch every page: pool sizes must not silently truncate at PostgREST's cap.
  for (let offset = 0; ; offset += 1000) {
    const { data, error: questionError } = await client.from("revision_questions")
      .select("question_id,type,prompt,metadata,options").eq("revision_id", revision.id)
      .order("position").range(offset, offset + 999);
    if (questionError || !data) throw serviceError();
    for (const row of data) {
      const base = { id: row.question_id, prompt: row.prompt, metadata: row.metadata };
      if (row.type === "text-input") questions.push({ ...base, type: "text-input" });
      else if (row.type === "multiple-choice") questions.push({ ...base, type: "multiple-choice", options: row.options });
      else throw serviceError();
    }
    if (data.length < 1000) break;
  }
  // Abort if visibility or active revision changed during the paginated reads.
  const { data: current, error: currentError } = await client.from("quiz_editions").select("id")
    .eq("id", editionId).eq("visibility", "published").eq("active_revision_id", revision.id).maybeSingle();
  if (currentError) throw serviceError();
  if (!current) throw unavailable();
  let selected: PublicQuestion[];
  try { selected = selectAttemptQuestions(questions, filters, revision.settings, { previousQuestionIds: previous?.items.map((item) => item.questionId), attemptSize }); }
  catch { throw new AttemptError(attemptMessages.selection); }
  if (expectedCount !== undefined && selected.length !== expectedCount) throw new AttemptError(attemptMessages.selection);
  const { envelope, context } = issueAttempt(edition.id, revision.id, filters, selected, session, undefined, learnerId, attemptSize);
  // A large All selection must still fit the established start/retry cap.
  // Refuse explicitly rather than silently shrinking the learner’s selection.
  if (Buffer.byteLength(JSON.stringify({ editionId, filters, previousEnvelope: envelope, attemptSize, expectedCount: selected.length })) > 64 * 1024) {
    throw new AttemptError(attemptMessages.invalid, 413);
  }
  return {
    ...(attemptSize !== undefined ? { attemptSize } : {}),
    envelope, attemptId: context.attemptId,
    edition: { id: edition.id, number: edition.number, title: revision.title }, revisionId: revision.id,
    filters: context.filters, createdAt: context.createdAt, expiresAt: context.expiresAt, questions: selected,
  };
}
