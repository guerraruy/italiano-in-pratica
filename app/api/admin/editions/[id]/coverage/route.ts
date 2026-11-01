import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { ImportError } from "@/lib/admin/import";
import { exportConjugationCoverage } from "@/lib/admin/coverage";
import { coverageIt as t } from "@/lib/strings/coverage-it";
import { adminIt } from "@/lib/strings/admin-it";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const report = await exportConjugationCoverage((await params).id);
    const status = report.sourceRevision.status === "draft" ? "bozza" : "pubblicata";
    return new NextResponse(JSON.stringify(report, null, 2) + "\n", { headers: { ...authHeaders,
      "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="copertura-${report.group.id}-r${report.sourceRevision.number}-${status}.json"`,
    } });
  } catch (error) {
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    return authError(error instanceof ImportError ? error.message : t.unavailable, error instanceof ImportError ? error.status : 503);
  }
}
