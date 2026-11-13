import "server-only";
import { z } from "zod";
import { verifyAttempt, type AttemptContext } from "./envelope";
import { AttemptError, attemptMessages } from "./errors";
import type { AttemptPersistence, AttemptResult } from "./result";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { scoreQuiz } from "@/lib/quiz/scoring";
import type { ProtectedAnswer } from "@/lib/validation/import-schema";
import { createGradingClient } from "@/lib/supabase/grading";

const responseSchema = z.strictObject({
  questionId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/),
  answer: z.string().max(10000),
});
const submissionSchema = z.strictObject({
  envelope: z.string().min(1), answers: z.array(responseSchema).min(1).max(5000),
});
const storedItemSchema = z.object({
  questionId: z.string(), type: z.enum(["multiple-choice", "text-input"]),
  options: z.array(z.object({ id: z.string(), text: z.string() })).nullable(),
  correctOptionId: z.string().nullable(), acceptedAnswers: z.array(z.string().refine((s) => normalizeAnswer(s) !== "")).min(1).nullable(),
  explanation: z.string().nullable(),
});

export async function submitAttempt(input: unknown, session: string | undefined,
  clientFactory = createGradingClient,
  persist?: (context: AttemptContext, result: AttemptResult) => Promise<AttemptPersistence>,
  beforeGrading?: (context: AttemptContext) => Promise<void>): Promise<AttemptResult> {
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) throw new AttemptError(attemptMessages.submission);
  const { envelope, answers } = parsed.data;
  const context = verifyAttempt(envelope, session);
  const responses = new Map(answers.map((answer) => [answer.questionId, answer.answer]));
  if (answers.length !== context.items.length || responses.size !== answers.length
    || context.items.some((item) => !responses.has(item.questionId)
      || (item.optionIds && normalizeAnswer(responses.get(item.questionId)!) !== "" && !item.optionIds.includes(responses.get(item.questionId)!)))) {
    throw new AttemptError(attemptMessages.submission);
  }
  // Invalid input still consumes the route IP quota, but cannot exhaust a
  // legitimate attempt's retry allowance before exact membership/option validation.
  await beforeGrading?.(context);
  const serviceError = () => new AttemptError(attemptMessages.gradingService, 503);
  // Only verified context IDs reach the privileged projection; never use the
  // current active revision, user-controlled IDs or an authenticated user client.
  const { data, error } = await clientFactory().rpc("get_attempt_grading_items", {
    pinned_edition: context.editionId, pinned_revision: context.revisionId,
    selected_questions: context.items.map((item) => item.questionId),
  });
  if (error) throw serviceError();
  if (Array.isArray(data) && data.length === 0) throw new AttemptError(attemptMessages.unavailable, 410);
  const stored = z.array(storedItemSchema).safeParse(data);
  if (!stored.success || stored.data.length !== context.items.length) throw serviceError();
  const keys: ProtectedAnswer[] = stored.data.map((row, index) => {
    const item = context.items[index];
    if (row.questionId !== item.questionId) throw serviceError();
    const base = { questionId: row.questionId, ...(row.explanation === null ? {} : { explanation: row.explanation }) };
    if (row.type === "multiple-choice") {
      const ids = row.options?.map((option) => option.id);
      if (!ids || !item.optionIds || ids.length !== item.optionIds.length
        || new Set(ids).size !== ids.length || !ids.every((id) => item.optionIds!.includes(id))
        || !row.correctOptionId || !ids.includes(row.correctOptionId)) throw serviceError();
      return { ...base, type: row.type, correctOptionId: row.correctOptionId };
    }
    if (item.optionIds || !row.acceptedAnswers) throw serviceError();
    return { ...base, type: row.type, acceptedAnswers: row.acceptedAnswers };
  });
  const score = scoreQuiz(keys, answers);
  const result: AttemptResult = { ...score, items: keys.map((key, index) => ({
    ...score.items[index], type: key.type, answer: responses.get(key.questionId)!,
    correctAnswers: key.type === "multiple-choice" ? [key.correctOptionId] : key.acceptedAnswers,
    ...(key.explanation === undefined ? {} : { explanation: key.explanation }),
  })) };
  return persist ? { ...result, persistence: await persist(context, result) } : result;
}
