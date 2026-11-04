import { abuseIt } from "@/lib/strings/abuse-it";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse, guardAttempt } from "@/lib/abuse/limits";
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
    const limited = await guardAbuse(request, "submit");
    if (limited) return limited;
    const input = await readAttemptInput(request, 2 * 1024 * 1024);
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const result = await submitAttempt(input, session, undefined, persistAttempt, async context => {
      const replayLimit = await guardAttempt(context.attemptId);
      if (replayLimit) throw new AttemptError(replayLimit.status === 429 ? abuseIt.limited : attemptMessages.gradingService,
        replayLimit.status, Number(replayLimit.headers.get("retry-after")) || undefined);
    });
    return NextResponse.json(result, { headers: attemptResponseHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    return NextResponse.json({ error: error instanceof AttemptError ? error.message : attemptMessages.gradingService }, {
      status: error instanceof AttemptError ? error.status : 503, headers: { ...attemptResponseHeaders, ...(error instanceof AttemptError && error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {}) },
    });
  }
}
