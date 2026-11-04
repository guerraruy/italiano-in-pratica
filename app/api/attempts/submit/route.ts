import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/attempts/envelope";
import { AttemptError, attemptMessages } from "@/lib/attempts/errors";
import { attemptResponseHeaders, checkAttemptOrigin, readAttemptInput } from "@/lib/attempts/http";
import { submitAttempt } from "@/lib/attempts/submit";
import { persistAttempt } from "@/lib/attempts/persistence";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    checkAttemptOrigin(request);
    const input = await readAttemptInput(request, 2 * 1024 * 1024);
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const result = await submitAttempt(input, session, undefined, persistAttempt);
    return NextResponse.json(result, { headers: attemptResponseHeaders });
  } catch (error) {
    return NextResponse.json({ error: error instanceof AttemptError ? error.message : attemptMessages.gradingService }, {
      status: error instanceof AttemptError ? error.status : 503, headers: attemptResponseHeaders,
    });
  }
}
