import { NextResponse } from "next/server";
import { getAdminCatalog } from "@/lib/admin/catalog";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { adminIt } from "@/lib/strings/admin-it";

export async function GET() {
  try { return NextResponse.json(await getAdminCatalog(), { headers: authHeaders }); }
  catch (error) {
    const status = error instanceof AuthorizationError ? error.status : 503;
    return authError(status === 401 ? adminIt.expired : status === 403 ? adminIt.denied : adminIt.unavailable, status);
  }
}
