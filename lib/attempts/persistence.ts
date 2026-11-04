import "server-only";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { createGradingClient } from "@/lib/supabase/grading";
import type { AttemptContext } from "./envelope";
import type { AttemptResult, AttemptPersistence } from "./result";

/** Absence/failure never gates public practice. Only a live eligible identity is signed. */
export async function eligibleAttemptLearner(client: Awaited<ReturnType<typeof createClient>>) {
  const account = await getCurrentAccount(client);
  return account?.user.email_confirmed_at && account.status.email_verified
    && account.status.role === "student" && account.status.approval_status === "approved"
    ? account.user.id : undefined;
}

/** Called only with the verified envelope and the existing trusted scorer's result. */
export async function persistAttempt(context: AttemptContext, result: AttemptResult,
  clientFactory = createClient, trustedFactory = createGradingClient): Promise<AttemptPersistence> {
  if (!context.learnerId) return "not-saved";
  try {
    const learnerId = await eligibleAttemptLearner(await clientFactory());
    if (learnerId !== context.learnerId) return "ineligible";
    const { data, error } = await trustedFactory().rpc("save_graded_attempt", {
      learner_id: learnerId, attempt_id: context.attemptId,
      pinned_edition: context.editionId, pinned_revision: context.revisionId,
      selected_filters: context.filters, started_seconds: context.createdAt,
      total_items: result.total, correct_items: result.correct,
      graded_items: result.items.map((item, position) => ({
        questionId: item.questionId, answer: item.answer, correct: item.correct,
        optionOrder: context.items[position].optionIds ?? null,
      })),
    });
    if (error) return error.code === "23505" ? "conflict" : error.code === "42501" ? "ineligible" : "failed";
    return data === context.attemptId ? "saved" : "failed";
  } catch { return "failed"; }
}
