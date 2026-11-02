import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { ContentExportError, exportPublishedContent } from "@/lib/admin/content-export";
import { adminIt } from "@/lib/strings/admin-it";
import { contentExportIt as t } from "@/lib/strings/content-export-it";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const bytes = await exportPublishedContent();
    return new NextResponse(new Uint8Array(bytes), { headers: { ...authHeaders,
      "Content-Type": "application/zip", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": 'attachment; filename="italiano-in-pratica-contenuti-pubblicati.zip"',
    } });
  } catch (error) {
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    // No provider messages, content, keys or stack traces in responses/logs.
    return authError(error instanceof ContentExportError ? error.message : t.unavailable, error instanceof ContentExportError ? error.status : 503);
  }
}
