import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { AccountApprovalError, transitionStudent } from "@/lib/admin/account-approval";
import { approvalIt as t } from "@/lib/strings/account-approval-it";
import { adminIt } from "@/lib/strings/admin-it";
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    let input: unknown;
    try { input = await readLoginInput(request); } catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); throw new AccountApprovalError(t.invalid); }
    return NextResponse.json(await transitionStudent((await params).id, input), { headers: authHeaders });
  } catch (error) {
    if (error instanceof AuthorizationError) return authError(error.message, error.status);
    return authError(error instanceof AccountApprovalError ? error.message : t.uncertain, error instanceof AccountApprovalError ? error.status : 503);
  }
}
