import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { publishDraft } from "@/lib/admin/publication";
import { ImportError } from "@/lib/admin/import";
import { adminIt } from "@/lib/strings/admin-it";
import { publicationIt as t } from "@/lib/strings/publication-it";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    let input: unknown;
    try { input = await readLoginInput(request); }
    catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); throw new ImportError(t.invalid); }
    const result = await publishDraft((await params).id, input);
    return NextResponse.json(result, { status: result.success ? 200 : 422, headers: authHeaders });
  } catch (error) {
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    const failure = error instanceof ImportError ? error : new ImportError(t.unavailable, 503);
    return NextResponse.json({ success: false, errors: [{ path: failure.path, message: failure.message }], warnings: [] }, { status: failure.status, headers: authHeaders });
  }
}
