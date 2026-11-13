import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { boundedReader } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/authorization";
import { validAuthOrigin } from "@/lib/auth/http";
import { saveDraft } from "@/lib/admin/editor";
import { editorIt } from "@/lib/strings/editor-it";
import { DEFAULT_REVISION_LIMITS } from "@/lib/validation/import-schema";
import { NextResponse } from "next/server";
import { getDraftPreview, ImportError } from "@/lib/admin/import";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { adminIt } from "@/lib/strings/admin-it";
import { importIt as t } from "@/lib/strings/import-it";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return NextResponse.json(await getDraftPreview((await params).id), { headers: authHeaders }); }
  catch (error) {
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    return authError(t.previewFailed, error instanceof ImportError ? error.status : 503);
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new ImportError(editorIt.invalid);
    const reader = boundedReader(request.body);
    if (!reader) throw new ImportError(editorIt.invalid);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > DEFAULT_REVISION_LIMITS.maxBytes) { await reader.cancel(); throw new ImportError(t.tooLarge, 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let raw: string;
    try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks)); }
    catch { throw new ImportError(editorIt.invalid); }
    const result = await saveDraft((await params).id, request.headers.get("x-draft-version"), raw);
    return NextResponse.json(result, { status: result.success ? 200 : 422, headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    const failure = error instanceof ImportError ? error : new ImportError(editorIt.unavailable, 503);
    return NextResponse.json({ success: false, errors: [{ path: failure.path, message: failure.message }], warnings: [] }, { status: failure.status, headers: authHeaders });
  }
}
