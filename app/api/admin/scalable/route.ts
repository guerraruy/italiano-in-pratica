import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { authHeaders, validAuthOrigin } from "@/lib/auth/http";
import { guardAbuse } from "@/lib/abuse/limits";
import { boundedReader, RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { boundedAdminResponse, nativeAdminAvailable } from "@/lib/admin/scalable-transport";
import { scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { ImportError } from "@/lib/admin/import";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
import { z, ZodError } from "zod";
import { readImportDestination } from "@/lib/admin/import-destination";
import { primaryCategory, primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";
export async function POST(request: NextRequest) {
  try {
    const { client, user } = await requireAdmin();
    if (!validAuthOrigin(request)) throw new ImportError("Origine della richiesta non valida.", 403);
    const limited = await guardAbuse(request, "admin", user.id); if (limited) return limited;
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new RequestInputError(415);
    const reader = boundedReader(request.body); if (!reader) throw new RequestInputError(400);
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 2097152) { reader.cancel(); throw new RequestInputError(413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let body;
    try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks))); }
    catch { throw new RequestInputError(400); }
    const operation = request.headers.get("x-admin-operation") ?? "";
    if (!["preview", "append-proof", "upload-check", "confirm", "edit", "settings", "incoming", "warnings"].includes(operation) && size > 16384) throw new RequestInputError(413);
    const result = operation === "import-destination"
      ? await readImportDestination(z.strictObject({ groupId: z.uuid() }).parse(body).groupId)
      : operation === "import-group" ? await readImportGroup(body, client)
        : operation === "upload-check" ? await checkUpload(body) : await scalableAdminOperation(operation, body);
    // Receipt recovery is read-only, but a disabled native confirmation must
    // still fail closed instead of looking like an enabled transport success.
    if (["confirm", "edit", "settings"].includes(operation) && result && "replayed" in result && result.replayed === true && !await nativeAdminAvailable()) throw new ImportError(t.inactive, 409);
    const items = result && "items" in result ? result.items : undefined;
    const budget = ["page", "preview", "incoming", "export"].includes(operation)
      ? operation === "export" || (Array.isArray(items) && items.length === 1) ? 2097152 : 524288 : 131072;
    const serialized = boundedAdminResponse(result, budget);
    return new NextResponse(serialized, { status: result && "success" in result && result.success === false ? 422 : 200, headers: { ...authHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    const failure = error instanceof AuthorizationError ? new ImportError(error.message, error.status)
      : error instanceof ZodError ? new ImportError(t.invalid, 400, error.issues[0]?.path.map(String).join(".") || "$")
        : error instanceof ImportError ? error : new ImportError(t.failed, 503);
    return NextResponse.json({ success: false, code: failure.code, errors: [{ path: failure.path, message: failure.message }] }, { status: failure.status, headers: authHeaders });
  }
}

async function checkUpload(body: unknown) {
  const { groupId, raw } = z.strictObject({ groupId: z.uuid(), raw: z.string() }).parse(body);
  const result = validateIncrementalBatch(raw);
  if (!result.success) return result;
  const destination = await readImportDestination(groupId);
  for (const question of result.data.questions) {
    const category = primaryCategory(question.metadata);
    if (category !== destination.category) {
      throw new ImportError(t.categoryMismatch(category, destination.name, category && primaryCategoryLabel(category)), 422);
    }
  }
  return destination;
}

async function readImportGroup(body: unknown, client: Awaited<ReturnType<typeof requireAdmin>>["client"]) {
  const { revisionId } = z.strictObject({ revisionId: z.uuid() }).parse(body);
  const { data, error } = await client.from("edition_revisions").select("edition_id").eq("id", revisionId).maybeSingle();
  if (error || !data) throw new ImportError(t.failed, 503);
  return { groupId: z.uuid().parse(data.edition_id) };
}
