import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { boundedReader } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, validAuthOrigin } from "@/lib/auth/http";
import { ImportError, saveImport, previewImport } from "@/lib/admin/import";
import { DEFAULT_IMPORT_LIMITS } from "@/lib/validation/import-schema";
import { adminIt } from "@/lib/strings/admin-it";
import { importIt as t } from "@/lib/strings/import-it";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new ImportError(t.invalid);
    const reader = boundedReader(request.body);
    if (!reader) throw new ImportError(t.invalid);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > DEFAULT_IMPORT_LIMITS.maxBytes) { await reader.cancel(); throw new ImportError(t.tooLarge, 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let raw: string;
    try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)); }
    catch { throw new ImportError(t.invalid); }
    const promptMode = request.headers.get("x-import-prompts") ?? "preserve";
    if (!["preserve", "simplify"].includes(promptMode)) throw new ImportError("Scegli se conservare i testi o esaminare le semplificazioni.", 422, "prompts");
    const simplify = promptMode === "simplify";
    const conversion = request.headers.has("x-import-category") ? { destination: request.headers.get("x-import-category")!, confirmed: request.headers.get("x-import-convert") === "confirmed" } : undefined;
    const preview = request.headers.get("x-import-preview");
    const result = preview === "true" || preview === "proof"
      ? await previewImport(raw, request.headers.get("x-import-action"), request.headers.get("x-import-source"), conversion, simplify)
      : await saveImport(raw, request.headers.get("x-import-action"), request.headers.get("x-import-source"), { conversion, simplify, recover: request.headers.get("x-import-recover") === "1", token: request.headers.get("x-import-preview-token") });
    if (preview === "proof" && result.success && "preview" in result && result.data && result.token) {
      return NextResponse.json({ success: true, token: result.token, incoming: result.data.questions.length, warnings: result.warnings.slice(0, 20) }, { headers: authHeaders });
    }
    return NextResponse.json(result, { status: result.success ? ("preview" in result ? 200 : 201) : 422, headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    const failure = error instanceof ImportError ? error : new ImportError(t.unavailable, 503);
    return NextResponse.json({ success: false, code: failure.code, errors: [{ path: failure.path, message: failure.message }], warnings: [] }, { status: failure.status, headers: authHeaders });
  }
}
