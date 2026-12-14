import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { createGradingClient } from "@/lib/supabase/grading";
import { ImportError } from "./import";
import { nativeAdminEnabled, transportFailure } from "./scalable-transport";

const count = z.number().int().nonnegative().safe();
const confirmation = z.strictObject({
  draftId: z.uuid(), activeId: z.uuid(), version: z.string().regex(/^[a-f0-9]{64}$/),
});
const preview = confirmation.extend({
  groupId: z.uuid(), name: z.string(), number: count.positive(), count,
  changes: z.object({ added: count, modified: count, removed: count }).nullable(),
});
export type DiscardPreview = z.infer<typeof preview>;

function checkGroup(groupId: string) {
  if (!nativeAdminEnabled()) transportFailure("55000");
  if (!z.uuid().safeParse(groupId).success) transportFailure("22023");
}

export async function previewDiscard(groupId: string, draftId: string | null) {
  const { client } = await requireAdmin();
  checkGroup(groupId);
  if (!z.uuid().safeParse(draftId).success) transportFailure("22023");
  const { data, error } = await client.rpc("preview_draft_discard", { group_id: groupId, draft_id: draftId });
  if (error) transportFailure(error.code);
  const result = preview.safeParse(data);
  if (!result.success || result.data.groupId !== groupId || result.data.draftId !== draftId) transportFailure("40001");
  return result.data;
}

export async function discardDraft(groupId: string, input: unknown) {
  const { user } = await requireAdmin();
  checkGroup(groupId);
  const parsed = confirmation.safeParse(input);
  if (!parsed.success) transportFailure("22023");
  const { draftId, activeId, version } = parsed.data;
  const { data, error } = await createGradingClient().rpc("discard_quiz_draft", {
    actor_id: user.id, group_id: groupId, draft_id: draftId, active_id: activeId, expected_version: version,
  }).abortSignal(AbortSignal.timeout(80_000));
  if (error) transportFailure(error.code);
  if (data !== draftId) throw new ImportError("Esito non verificato. Controlla lo stato del gruppo.", 503);
  return { discarded: draftId };
}
