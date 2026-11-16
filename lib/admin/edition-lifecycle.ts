import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { getPublishedRevisionPreview, ImportError } from "@/lib/admin/import";
import { editionLifecycleIt as t } from "@/lib/strings/edition-lifecycle-it";

import { hasCompanionStorage, manageScalableGroup } from "./scalable-lifecycle";

const editionSchema = z.object({
  display_name: z.string().nullable().optional(), id: z.uuid(), quiz_id: z.uuid(), number: z.number().int().positive(),
  visibility: z.enum(["published", "unpublished", "archived"]),
  active_revision_id: z.uuid().nullable(), updated_at: z.string(),
});
const common = {
  version: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/),
  activeRevisionId: z.uuid().nullable(),
};
const groupNameSchema = z.string().trim().min(1).max(200);
const inputSchema = z.discriminatedUnion("operation", [
  z.object({ ...common, operation: z.literal("copy"), operationId: z.uuid().optional(), number: z.number().int().positive().max(2147483647), title: z.string().trim().min(1).max(200) }).strict(),
  z.object({ ...common, operation: z.literal("rename"), title: groupNameSchema }).strict(),
  z.object({ ...common, operation: z.enum(["unpublish", "archive"]) }).strict(),
]);
export async function getEditionMetadata(id: string) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid, 404);
  try {
    const { data, error } = await client.from("quiz_editions").select("id,quiz_id,number,visibility,active_revision_id,updated_at,display_name").eq("id", id).maybeSingle();
    if (error) throw new ImportError(t.unavailable, 503);
    if (!data) throw new ImportError(t.invalid, 404);
    const edition = editionSchema.parse(data);
    const { data: quiz, error: quizError } = await client.from("quizzes").select("title,primary_category").eq("id", edition.quiz_id).single();
    if (quizError || !quiz) throw new ImportError(t.unavailable, 503);
    return { ...edition, quizTitle: quiz.title as string, category: quiz.primary_category as string };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(t.unavailable, 503);
  }
}
export async function getEditionLifecycle(id: string) {
  const { client } = await requireAdmin();
  const edition = await getEditionMetadata(id);
  try {
    const { data: audit, error } = await client.from("edition_lifecycle_metadata").select("copied_from_revision_id,lifecycle_by").eq("edition_id", id).maybeSingle();
    if (error) throw new ImportError(t.unavailable, 503);
    return { ...edition, copied_from_revision_id: z.uuid().nullable().parse(audit?.copied_from_revision_id ?? null),
      lifecycle_by: z.uuid().nullable().parse(audit?.lifecycle_by ?? null) };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(t.unavailable, 503);
  }
}
export async function manageEdition(id: string, input: unknown) {
  const { client } = await requireAdmin();
  const parsed = inputSchema.safeParse(input);
  if (!z.uuid().safeParse(id).success || !parsed.success) throw new ImportError(t.invalid);
  const data = parsed.data;
  if (data.operation !== "rename" && await hasCompanionStorage(client, id)) {
    return manageScalableGroup({ ...data, groupId: id });
  }
  if (data.operation === "copy") {
    if (!data.activeRevisionId) throw new ImportError(t.conflict, 409);
    // Reuse authoritative stored JSON v1 validation. Only immutable published
    // content is copied; the transaction checks its current edition pointer.
    const preview = await getPublishedRevisionPreview(data.activeRevisionId);
    if (preview.editionId !== id) throw new ImportError(t.conflict, 409);
  }
  const { data: result, error } = data.operation === "rename" ? await client.rpc("rename_quiz_group", {
    group_id: id, expected_version: data.version, expected_active_revision: data.activeRevisionId, group_name: data.title,
  }) : await client.rpc("manage_quiz_edition", {
    edition_id: id, expected_version: data.version, expected_active_revision: data.activeRevisionId,
    operation: data.operation, new_number: data.operation === "copy" ? data.number : null,
    new_title: data.operation === "copy" ? data.title : null,
  });
  if (error) {
    if (["P0002", "23505"].includes(error.code)) throw new ImportError(t.conflict, 409);
    throw new ImportError(t.unavailable, 503);
  }
  const uuid = z.uuid().safeParse(result);
  if (!uuid.success) throw new ImportError(t.unavailable, 503);
  return { success: true as const, id: uuid.data };
}
