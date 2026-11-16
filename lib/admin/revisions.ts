import "server-only";
import { scalableAdminOperation, getScalableContext } from "./scalable-imports";
import { nativeAdminRpc, progressSchema } from "./scalable-transport";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { revisionsIt as t } from "@/lib/strings/revisions-it";

const revisionSchema = z.object({
  id: z.uuid(), number: z.number().int().positive(), title: z.string(), status: z.enum(["draft", "published"]),
  created_at: z.string(), updated_at: z.string(), published_at: z.string().nullable(),
  edited_by: z.uuid().nullable(), source_revision_id: z.uuid().nullable(),
});
export async function getRevisionHistory(id: string) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.failed, 404);
  try {
    const { data: edition, error } = await client.from("quiz_editions").select("id,quiz_id,number,active_revision_id,visibility").eq("id", id).maybeSingle();
    if (error) throw new ImportError(t.failed, 503);
    if (!edition) throw new ImportError(t.failed, 404);
    const { data: quiz, error: quizError } = await client.from("quizzes").select("title").eq("id", edition.quiz_id).single();
    if (quizError || !quiz) throw new ImportError(t.failed, 503);
    const rows: unknown[] = [];
    let beforeNumber: number | undefined;
    for (;;) {
      let query = client.from("edition_revisions")
        .select("id,number,title,status,created_at,updated_at,published_at,edited_by,source_revision_id")
        .eq("edition_id", id).order("number", { ascending: false }).limit(1000);
      if (beforeNumber !== undefined) query = query.lt("number", beforeNumber);
      const { data, error } = await query;
      if (error || !data) throw new ImportError(t.failed, 503);
      rows.push(...data);
      if (data.length < 1000) break;
      // Keyset pagination keeps concurrent newly appended drafts from shifting
      // later pages and duplicating entries. Revision numbers never change here.
      beforeNumber = data[data.length - 1].number;
    }
    // An admin may publish while this paginated list is assembled. Fail closed
    // instead of labelling a stale active pointer as the current revision.
    const { data: current, error: checkError } = await client.from("quiz_editions").select("active_revision_id,visibility").eq("id", id).single();
    if (checkError || !current) throw new ImportError(t.failed, 503);
    if (current.active_revision_id !== edition.active_revision_id || current.visibility !== edition.visibility) throw new ImportError(t.conflict, 409);
    return { editionId: id, editionNumber: edition.number as number, quizTitle: quiz.title as string,
      activeRevisionId: edition.active_revision_id as string | null, revisions: z.array(revisionSchema).parse(rows) };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError(t.failed, 503);
  }
}

export async function createCorrection(id: string, input: unknown) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid);
  const native = await getScalableContext(id);
  if (native) {
    const value = z.strictObject({ operationId: z.uuid() }).safeParse(input);
    if (!value.success) throw new ImportError(t.invalid);
    const result = await nativeAdminRpc("begin", { groupId: native.groupId, sourceId: id, activeRevisionId: native.activeRevisionId, operationId: value.data.operationId }, progressSchema);
    return { success: true as const, id: result.revisionId };
  }
  if (!z.object({}).strict().safeParse(input).success) throw new ImportError(t.invalid);
  // No document, role, target edition or source key comes from the browser.
  // Immutable source rows are copied in one RLS-protected database transaction.
  const { data, error } = await client.rpc("create_quiz_correction", { source_id: id });
  if (error) {
    if (["P0002", "23505"].includes(error.code)) throw new ImportError(t.conflict, 409);
    throw new ImportError(t.unavailable, 503);
  }
  const result = z.uuid().safeParse(data);
  if (!result.success) throw new ImportError(t.unavailable, 503);
  return { success: true as const, id: result.data };
}

export async function getNativeRevisionHistory(id: string, cursor: string | null) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success || (cursor && cursor.length > 32768)) throw new ImportError(t.invalid);
  const { data, error } = await client.from("edition_revisions").select("id").eq("edition_id", id).order("number", { ascending: false }).limit(1);
  if (error) throw new ImportError(t.failed, 503);
  const context = data?.[0] ? await getScalableContext(data[0].id) : null;
  if (!context) return null;
  return { backend: "versions" as const, ...await scalableAdminOperation("metadata", { revisionId: context.revisionId, generation: context.generation, kind: "history", cursor }) };
}
