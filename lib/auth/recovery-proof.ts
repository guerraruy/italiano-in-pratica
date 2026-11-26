import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const RECOVERY_COOKIE = process.env.NODE_ENV === "production" ? "__Host-iip-recovery" : "iip-recovery";
export const RECOVERY_SECONDS = 900;
// The email callback redirects from another site; Strict withholds this proof on
// the first reset-page request. Lax permits that top-level GET, while reset POST
// still requires the exact Origin, validated Auth session and single-use proof.
export const recoveryCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: RECOVERY_SECONDS };
type Proof = { user: string; session: string; nonce: string; expires: number };
function signature(value: string) {
  const key = process.env.ATTEMPT_SIGNING_SECRET;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new Error("Recovery configuration unavailable");
  return createHmac("sha256", key).update("auth-recovery:v1:" + value).digest("base64url");
}
export function sessionId(token: string): string | null {
  // Only call after provider validation (getUser), or on verifyOtp's response.
  try { const value = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).session_id;
    return typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value) ? value : null;
  } catch { return null; }
}
export function createRecoveryProof(user: string, session: string, now = Date.now()) {
  const value = Buffer.from(JSON.stringify({ user, session, nonce: randomBytes(24).toString("hex"), expires: now + RECOVERY_SECONDS * 1000 })).toString("base64url");
  return value + "." + signature(value);
}
export function readRecoveryProof(raw: string | undefined, now = Date.now()): Proof | null {
  if (!raw || raw.length > 1024) return null;
  try {
    const parts = raw.split("."); if (parts.length !== 2) return null;
    const supplied = Buffer.from(parts[1]), expected = Buffer.from(signature(parts[0]));
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
    const p = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    if (typeof p.user !== "string" || typeof p.session !== "string" || !/^[a-f0-9]{48}$/.test(p.nonce) ||
      !Number.isSafeInteger(p.expires) || p.expires <= now || p.expires > now + RECOVERY_SECONDS * 1000) return null;
    return p;
  } catch { return null; }
}
