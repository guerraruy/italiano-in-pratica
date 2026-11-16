import "server-only";
import { hasCompanionStorage } from "./scalable-lifecycle";
import { nativeAdminRpc } from "./scalable-transport";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { groupDeletionIt as t } from "@/lib/strings/group-deletion-it";

const count = z.number().int().nonnegative().safe();
const previewSchema = z.object({
  id: z.uuid(), number: count, displayName: z.string().nullable(), quizTitle: z.string(), title: z.string().nullable(),
  slug: z.string(), category: z.string(), published: z.boolean(), revisionCount: count,
  questionRecords: count, currentQuestions: count, attemptCount: count, answerCount: count, copyCount: count,
  physicalVersions: count.optional(), physicalKeys: count.optional(), activeCopies: count.optional(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type GroupDeletionPreview = z.infer<typeof previewSchema>;
const inputSchema = z.object({ fingerprint: previewSchema.shape.fingerprint, confirmation: z.literal("ELIMINA") }).strict();
function fail(code: string) {
  if (code === "55006") throw new ImportError(t.activeCopy, 409);
  if (code === "55000") throw new ImportError(t.inactive, 409);
  if (["P0002", "55P03", "40P01", "40001"].includes(code)) throw new ImportError(t.conflict, 409);
  if (code === "42501") throw new ImportError("Operazione non autorizzata.", 403);
  throw new ImportError(t.unavailable, 503);
}
export async function getGroupDeletionPreview(id: string): Promise<GroupDeletionPreview> {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid, 400);
  const { data, error } = await client.rpc("preview_quiz_group_deletion", { group_id: id });
  if (error) fail(error.code);
  const result = previewSchema.safeParse(data);
  if (!result.success || result.data.id !== id) throw new ImportError(t.unavailable, 503);
  return result.data;
}
export async function deleteGroup(id: string, input: unknown) {
  const { client } = await requireAdmin();
  const parsed = inputSchema.safeParse(input);
  if (!z.uuid().safeParse(id).success || !parsed.success) throw new ImportError(t.invalid, 400);
  if (await hasCompanionStorage(client, id)) {
    const result = await nativeAdminRpc("delete", { groupId: id, ...parsed.data }, z.uuid());
    if (result !== id) throw new ImportError(t.unavailable, 503);
    return { success: true as const };
  }
  const { data, error } = await client.rpc("delete_quiz_group", {
    group_id: id, expected_fingerprint: parsed.data.fingerprint, confirmation: parsed.data.confirmation,
  });
  if (error) fail(error.code);
  if (data !== id) throw new ImportError(t.unavailable, 503);
  return { success: true as const };
}
