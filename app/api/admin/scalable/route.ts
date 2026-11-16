import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { authHeaders, validAuthOrigin } from "@/lib/auth/http";
import { guardAbuse } from "@/lib/abuse/limits";
import { boundedReader, RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { ImportError } from "@/lib/admin/import";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
import { ZodError } from "zod";
export async function POST(request: NextRequest) {
  try {
    const { user } = await requireAdmin();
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
    const result = await scalableAdminOperation(request.headers.get("x-admin-operation") ?? "", body);
    const serialized = JSON.stringify(result);
    if (Buffer.byteLength(serialized, "utf8") > 2200000) throw new ImportError(t.large, 413);
    return new NextResponse(serialized, { headers: { ...authHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    const failure = error instanceof AuthorizationError ? new ImportError(error.message, error.status)
      : error instanceof ZodError ? new ImportError(t.invalid, 400, error.issues[0]?.path.map(String).join(".") || "$")
        : error instanceof ImportError ? error : new ImportError(t.failed, 503);
    return NextResponse.json({ success: false, errors: [{ path: failure.path, message: failure.message }] }, { status: failure.status, headers: authHeaders });
  }
}
