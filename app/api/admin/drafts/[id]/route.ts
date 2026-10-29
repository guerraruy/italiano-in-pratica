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
