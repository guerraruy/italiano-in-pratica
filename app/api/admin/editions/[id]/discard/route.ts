import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { discardDraft, previewDiscard } from "@/lib/admin/discard-draft";
import { ImportError } from "@/lib/admin/import";
import { adminIt } from "@/lib/strings/admin-it";

type Context = { params: Promise<{ id: string }> };
function failure(error: unknown) {
  if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
  const issue = error instanceof ImportError ? error : new ImportError("Esito non verificato. Controlla lo stato del gruppo.", 503);
  return NextResponse.json({ success: false, errors: [{ path: issue.path, message: issue.message }] }, { status: issue.status, headers: authHeaders });
}
export async function GET(request: NextRequest, { params }: Context) {
  try { return NextResponse.json(await previewDiscard((await params).id, request.nextUrl.searchParams.get("draft")), { headers: authHeaders }); }
  catch (error) { return failure(error); }
}
export async function POST(request: NextRequest, { params }: Context) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    let input: unknown;
    try { input = await readLoginInput(request); } catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); throw new ImportError("Richiesta non valida."); }
    return NextResponse.json(await discardDraft((await params).id, input), { headers: authHeaders });
  } catch (error) { return failure(error); }
}
