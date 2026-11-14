import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { validAuthOrigin, readLoginInput, authError, authHeaders } from "@/lib/auth/http";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { saveCategoryDisplay, getAdminCategories } from "@/lib/admin/category-display";
import { ImportError } from "@/lib/admin/import";
import { categoryDisplayIt as t } from "@/lib/strings/category-display-it";

function failure(error: unknown) {
  if (error instanceof AuthorizationError) return authError(error.message, error.status);
  if (error instanceof RequestInputError) return inputErrorResponse(error);
  return authError(error instanceof ImportError ? error.message : t.unavailable, error instanceof ImportError ? error.status : 503);
}
export async function GET() {
  try { return NextResponse.json(await getAdminCategories(), { headers: authHeaders }); }
  catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin();
    if (!validAuthOrigin(request)) return authError("Richiesta non autorizzata.", 403);
    const limited = await guardAbuse(request, "admin", actor.user.id);
    if (limited) return limited;
    let input;
    try { input = await readLoginInput(request); }
    catch (error) { if (error instanceof RequestInputError) throw error; throw new ImportError(t.invalid); }
    return NextResponse.json(await saveCategoryDisplay(input), { headers: authHeaders });
  } catch (error) { return failure(error); }
}
