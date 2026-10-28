import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { startAttempt } from "@/lib/attempts/start";
import { isAnonymousSession, newAnonymousSession, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/attempts/envelope";
import { AttemptError, attemptMessages } from "@/lib/attempts/errors";
import { attemptResponseHeaders, checkAttemptOrigin, readAttemptInput } from "@/lib/attempts/http";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    checkAttemptOrigin(request);
    const input = await readAttemptInput(request);
    const existing = request.cookies.get(SESSION_COOKIE)?.value;
    const session = isAnonymousSession(existing) ? existing : newAnonymousSession();
    const result = await startAttempt(await createClient(), input, session);
    const response = NextResponse.json(result, { status: 201, headers: attemptResponseHeaders });
    if (session !== existing) response.cookies.set(SESSION_COOKIE, session, SESSION_COOKIE_OPTIONS);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof AttemptError ? error.message : attemptMessages.service }, {
      status: error instanceof AttemptError ? error.status : 503, headers: attemptResponseHeaders,
    });
  }
}
