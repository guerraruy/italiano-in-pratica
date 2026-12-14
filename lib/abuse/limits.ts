import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { createGradingClient } from "@/lib/supabase/grading";
import { abuseLimits, type AbuseOperation } from "./config";
import { abuseIt } from "@/lib/strings/abuse-it";
import { bucketHash, localQuotaMode, requestIdentity } from "./identity";
import { attemptMessages } from "@/lib/attempts/errors";
import { isAnonymousSession, SESSION_COOKIE } from "@/lib/attempts/envelope";

export function abuseResponse(status: number, retryAfter?: number, serviceMessage = abuseIt.unavailable, validationShape = false) {
  const message = status === 429 ? abuseIt.limited : serviceMessage;
  // Both existing JSON and import-validation interfaces consume safe messages.
  return NextResponse.json(validationShape ? { error: message, success: false, errors: [{ path: "$", message }], warnings: [] } : { error: message }, {
    status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie, Origin",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) },
  });
}

export async function consumeLimit(category: string, identity: string, limits: readonly (readonly [number, number])[]) {
  let wait = 0;
  const client = createGradingClient();
  for (const [maximum, seconds] of limits) {
    const { data, error } = await client.rpc("consume_abuse_limit", {
      bucket_key: bucketHash(category, identity), max_requests: maximum, seconds,
    }).abortSignal(AbortSignal.timeout(4000));
    if (error || !Array.isArray(data) || data.length !== 1 || typeof data[0].allowed !== "boolean"
      || !Number.isInteger(data[0].retry_after) || data[0].retry_after < 0 || data[0].retry_after > seconds
      || (data[0].allowed && data[0].retry_after !== 0) || (!data[0].allowed && data[0].retry_after === 0)) throw new Error("Abuse storage unavailable");
    if (!data[0].allowed) wait = Math.max(wait, data[0].retry_after);
  }
  return wait;
}

export async function guardAbuse(request: NextRequest, operation: AbuseOperation, userId?: string) {
  try {
    // Broader local shared quotas allow automated/manual local work; still DB-backed.
    // Administrator routes pass the verified actor after requireAdmin.
    if (operation === "admin" && !userId) return abuseResponse(403, undefined, "Non hai i permessi per questa operazione.", true);
    const limits = operation !== "admin" && localQuotaMode() ? abuseLimits.local : abuseLimits[operation];
    let wait = await consumeLimit(`${operation}:ip`, requestIdentity(request.headers), limits);
    // Stop before allocating attacker-rotatable session buckets once IP is denied.
    if (wait) return abuseResponse(429, wait, abuseIt.unavailable, operation === "admin");
    if (userId) wait = Math.max(wait, await consumeLimit(`${operation}:user`, userId, operation === "admin" ? abuseLimits.adminUser : abuseLimits.user));
    if (operation === "start") {
      const session = request.cookies.get(SESSION_COOKIE)?.value;
      if (isAnonymousSession(session)) wait = Math.max(wait, await consumeLimit("start:session", session, abuseLimits.session));
    }
    return wait ? abuseResponse(429, wait, abuseIt.unavailable, operation === "admin") : undefined;
  } catch {
    // Fixed diagnostics only: never attach provider errors, URLs, headers or inputs.
    console.error(JSON.stringify({ operation, category: "abuse-storage-unavailable", status: 503 }));
    return abuseResponse(503, 5, operation === "start" ? attemptMessages.service : operation === "submit" ? attemptMessages.gradingService : abuseIt.unavailable, operation === "admin");
  }
}
export async function guardAttempt(attemptId: string) {
  try {
    const wait = await consumeLimit("submit:attempt", attemptId, abuseLimits.attempt);
    return wait ? abuseResponse(429, wait) : undefined;
  } catch {
    console.error(JSON.stringify({ operation: "submit", category: "abuse-storage-unavailable", status: 503 }));
    return abuseResponse(503, 5, attemptMessages.gradingService);
  }
}
