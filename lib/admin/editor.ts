import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { validateRevisionJson } from "@/lib/validation/import-schema";
import { editorIt as t } from "@/lib/strings/editor-it";

export async function saveDraft(id: string, version: unknown, raw: string) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success || typeof version !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(version)) throw new ImportError(t.invalid);
  const result = validateRevisionJson(raw, { mode: "draft" });
  if (!result.success) return result;
  const { error } = await client.rpc("save_quiz_draft", { revision_id: id, expected_version: version, document: result.data });
  if (error) {
    if (error.code === "P0002") throw new ImportError(t.conflict, 409);
    if (error.code === "P0003" || error.code === "23514") throw new ImportError(t.identity, 422, "questions");
    throw new ImportError(t.unavailable, 503);
  }
  return { success: true as const, id, warnings: result.warnings };
}
