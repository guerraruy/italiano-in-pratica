import "server-only";
import { getScalableContext } from "./scalable-imports";
import { publishCertifiedDraft } from "./scalable-publication";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { getDraftPreview, ImportError } from "@/lib/admin/import";
import { validateRevisionJson } from "@/lib/validation/import-schema";
import { publicationIt as t } from "@/lib/strings/publication-it";

const inputSchema = z.object({
  version: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/),
  activeRevisionId: z.uuid().nullable(),
}).strict();

export async function publishDraft(id: string, input: unknown) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid);
  if (await getScalableContext(id)) {
    const native = z.strictObject({ generation: z.number().int().nonnegative().safe(), activeRevisionId: z.uuid().nullable() }).safeParse(input);
    if (!native.success) throw new ImportError(t.invalid);
    return publishCertifiedDraft({ revisionId: id, ...native.data });
  }
  const parsed = inputSchema.safeParse(input);
  if (!z.uuid().safeParse(id).success || !parsed.success) throw new ImportError(t.invalid);
  let preview;
  try { preview = await getDraftPreview(id); }
  catch (error) {
    if (error instanceof ImportError && [404, 409].includes(error.status)) throw new ImportError(t.conflict, 409);
    throw error;
  }
  if (preview.version !== parsed.data.version || preview.activeRevisionId !== parsed.data.activeRevisionId) throw new ImportError(t.conflict, 409);
  // Always reconstruct and validate the stored snapshot, never client content or
  // the earlier preview's warning count. The RPC compares this exact document
  // again under locks before changing either publication field.
  const result = validateRevisionJson(JSON.stringify(preview.data), { mode: "publish" });
  if (!result.success) return result;
  const { error } = await client.rpc("publish_quiz_draft", {
    revision_id: id, expected_version: preview.version,
    expected_active_revision: preview.activeRevisionId, document: result.data,
  });
  if (error) {
    if (error.code === "P0002") throw new ImportError(t.conflict, 409);
    throw new ImportError(t.unavailable, 503);
  }
  return { success: true as const };
}
