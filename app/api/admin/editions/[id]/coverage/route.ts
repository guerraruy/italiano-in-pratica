import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders } from "@/lib/auth/http";
import { ImportError } from "@/lib/admin/import";
import { exportConjugationCoverage, logCoverageFailure } from "@/lib/admin/coverage";
import { coverageIt as t } from "@/lib/strings/coverage-it";
import { adminIt } from "@/lib/strings/admin-it";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const source = new URL(request.url).searchParams.get("source");
    if (source !== null && source !== "published" && source !== "draft") throw new ImportError(t.invalidSource, 422);
    const report = await exportConjugationCoverage((await params).id, source ?? undefined);
    const status = report.sourceRevision.status === "draft" ? "bozza" : "pubblicata";
    return new NextResponse(JSON.stringify(report, null, 2) + "\n", { headers: { ...authHeaders,
      "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="copertura-${report.group.id}-r${report.sourceRevision.number}-${status}.json"`,
    } });
  } catch (error) {
    logCoverageFailure({
      type: error instanceof Error ? error.name : "unknown",
      status: error instanceof AuthorizationError || error instanceof ImportError ? error.status : 503,
      // Only JavaScript shape errors; no provider messages, payloads or credentials.
      shapeError: error instanceof TypeError || error instanceof ReferenceError ? error.message : undefined,
      location: error instanceof Error ? error.stack?.split("\n").slice(1, 4) : undefined,
    });
    if (error instanceof AuthorizationError) return authError(error.status === 401 ? adminIt.expired : error.status === 403 ? adminIt.denied : adminIt.unavailable, error.status);
    return authError(error instanceof ImportError ? error.message : t.unavailable, error instanceof ImportError ? error.status : 503);
  }
}
