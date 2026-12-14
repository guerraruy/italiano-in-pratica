import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { boundedReader } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, validAuthOrigin } from "@/lib/auth/http";
import { ImportError } from "@/lib/admin/import";
import { previewIncremental, applyIncremental, legacyAppendRecoveryToken, recoverLegacyAppend } from "@/lib/admin/incremental";
import { DEFAULT_IMPORT_LIMITS } from "@/lib/validation/import-schema";
import { adminIt } from "@/lib/strings/admin-it";
import { importIt as t } from "@/lib/strings/import-it";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
    const operation = request.headers.get("x-import-operation");
    if (operation !== "preview" && operation !== "proof" && operation !== "confirm" && operation !== "receipt") throw new ImportError(t.invalid);
    const id = (await params).id;
    const source = request.headers.get("x-import-source");
    if (operation === "receipt") {
      const result = await recoverLegacyAppend(id, raw, source, request.headers.get("x-import-recovery-token") ?? "");
      return NextResponse.json(result, { headers: authHeaders });
    }
    const result = operation === "confirm" ? await applyIncremental(id, raw, source, request.headers.get("x-import-token")) : await previewIncremental(id, raw, source);
    if (operation === "proof" && result.success && "summary" in result) {
      return NextResponse.json({ success: true, token: result.token, recoveryToken: legacyAppendRecoveryToken(result, source, actor.user.id),
        incoming: result.summary.incoming, warnings: result.warnings.slice(0, 20), publishable: result.publishable }, { headers: authHeaders });
    }
    // Do not serialize internal base documents/group state. Authorized preview includes additions only.
    if (result.success && "summary" in result) return NextResponse.json({ success: true, token: result.token, summary: result.summary,
      coverage: result.coverage, filters: result.data.filters, warnings: result.warnings, similarities: result.similarities, publishable: result.publishable, additions: result.additions,
      title: result.group.display_name ?? result.target.data.edition.title, draftId: result.draftId, targetNumber: result.target.revisionNumber }, { headers: authHeaders });
    return NextResponse.json(result, { status: result.success ? 201 : 422, headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    const failure = error instanceof ImportError ? error : new ImportError(t.unavailable, 503);
    return NextResponse.json({ success: false, errors: [{ path: failure.path, message: failure.message }], warnings: [] }, { status: failure.status, headers: authHeaders });
  }
}
