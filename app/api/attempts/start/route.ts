import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { startAttempt } from "@/lib/attempts/start";
import { isAnonymousSession, newAnonymousSession, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "@/lib/attempts/envelope";
import { AttemptError, attemptMessages } from "@/lib/attempts/errors";

export const runtime = "nodejs";
const MAX_REQUEST_BYTES = 64 * 1024;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie, Origin" };

async function readInput(request: NextRequest): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new AttemptError(attemptMessages.invalid, 415);
  const reader = request.body?.getReader();
  if (!reader) throw new AttemptError(attemptMessages.invalid);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new AttemptError(attemptMessages.invalid, 413);
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof AttemptError) throw error;
    throw new AttemptError(attemptMessages.invalid);
  } finally { reader.releaseLock(); }
}

export async function POST(request: NextRequest) {
  try {
    // No cross-site browser starts; non-browser callers may omit Origin.
    const origin = request.headers.get("origin");
    // NextURL normalizes loopback IPs to localhost, and its internal hostname
    // may differ behind a proxy. Compare the browser Origin with the actual Host.
    const requestOrigin = new URL(`${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`).origin;
    if ((origin && origin !== requestOrigin) || request.headers.get("sec-fetch-site") === "cross-site") {
      throw new AttemptError(attemptMessages.invalid, 403);
    }
    const input = await readInput(request);
    const existing = request.cookies.get(SESSION_COOKIE)?.value;
    const session = isAnonymousSession(existing) ? existing : newAnonymousSession();
    const result = await startAttempt(await createClient(), input, session);
    const response = NextResponse.json(result, { status: 201, headers });
    if (session !== existing) response.cookies.set(SESSION_COOKIE, session, SESSION_COOKIE_OPTIONS);
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof AttemptError ? error.message : attemptMessages.service }, {
      status: error instanceof AttemptError ? error.status : 503, headers,
    });
  }
}
