import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { AccountApprovalError, listStudents } from "@/lib/admin/account-approval";
import { approvalIt as t } from "@/lib/strings/account-approval-it";
export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const query = request.nextUrl.searchParams;
    if ([...query.keys()].some(key => !["status", "after"].includes(key) || query.getAll(key).length !== 1)) throw new AccountApprovalError(t.invalid);
    return NextResponse.json(await listStudents(Object.fromEntries(query)), { headers: authHeaders });
  } catch (error) {
    if (error instanceof AuthorizationError) return authError(error.message, error.status);
    return authError(error instanceof AccountApprovalError ? error.message : t.unavailable, error instanceof AccountApprovalError ? error.status : 503);
  }
}
