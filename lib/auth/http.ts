import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { adminIt } from "@/lib/strings/admin-it";

export const authHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie, Origin" };
export function authError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: authHeaders });
}
export function validAuthOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const expected = new URL(`${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`).origin;
  return origin === expected && request.headers.get("sec-fetch-site") !== "cross-site";
}
export async function readLoginInput(request: NextRequest): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new Error(adminIt.invalid);
  const reader = request.body?.getReader();
  if (!reader) throw new Error(adminIt.invalid);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024) { await reader.cancel(); throw new Error(adminIt.invalid); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { reader.releaseLock(); }
}
