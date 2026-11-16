import { boundedAdminResponse } from "@/lib/admin/scalable-transport";
import { getNativeRevisionHistory, getRevisionHistory } from "@/lib/admin/revisions";
import { NextResponse } from "next/server";
import { ImportError } from "@/lib/admin/import";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { adminIt } from "@/lib/strings/admin-it";
import { revisionsIt as t } from "@/lib/strings/revisions-it";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = (await params).id;
    const cursor = new URL(_request.url).searchParams.get("cursor");
    const native = await getNativeRevisionHistory(id, cursor);
    if (native) return new NextResponse(boundedAdminResponse(native, 131072), { headers: { ...authHeaders, "Content-Type": "application/json" } });
    return NextResponse.json(await getRevisionHistory(id), { headers: authHeaders });
  }
  catch (error) {
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    return authError(t.failed, error instanceof ImportError ? error.status : 503);
  }
}
