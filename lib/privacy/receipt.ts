import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const ERASURE_COOKIE = process.env.NODE_ENV === "production" ? "__Host-iip-erasure" : "iip-erasure";
export const RECEIPT_SECONDS = 15 * 60;
export const receiptOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/", maxAge: RECEIPT_SECONDS };
const schema = z.object({ userId: z.uuid(), requestId: z.uuid(), expires: z.number().int() }).strict();
export type ErasureReceipt = z.infer<typeof schema>;
function mac(payload: string) {
  const key = process.env.ATTEMPT_SIGNING_SECRET;
  if (!/^[a-f0-9]{64}$/i.test(key ?? "")) throw new Error("Erasure configuration unavailable");
  return createHmac("sha256", Buffer.from(key!, "hex")).update(`iip-erasure-v1\0${payload}`).digest();
}
export function issueReceipt(userId: string, requestId: string, now = Math.floor(Date.now() / 1000)) {
  const payload = Buffer.from(JSON.stringify(schema.parse({ userId, requestId, expires: now + RECEIPT_SECONDS }))).toString("base64url");
  return `${payload}.${mac(payload).toString("base64url")}`;
}
export function readReceipt(value?: string, now = Math.floor(Date.now() / 1000)): ErasureReceipt | null {
  if (!value || value.length > 1024) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return null;
  const signature = Buffer.from(parts[1], "base64url");
  if (signature.length !== 32 || !timingSafeEqual(signature, mac(parts[0]))) return null;
  try {
    const result = schema.parse(JSON.parse(Buffer.from(parts[0], "base64url").toString()));
    return result.expires > now && result.expires <= now + RECEIPT_SECONDS ? result : null;
  } catch { return null; }
}
