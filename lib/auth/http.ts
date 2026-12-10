import { boundedReader, RequestInputError } from "@/lib/abuse/body";
import "server-only";
import { NextRequest, NextResponse } from "next/server";

export const authHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie, Origin" };
export function authError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: authHeaders });
}
export function validAuthOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const expected = new URL(`${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`).origin;
  return origin === expected && request.headers.get("sec-fetch-site") !== "cross-site";
}
export async function readAuthBody(request: NextRequest, contentType: string, limit: number) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== contentType) throw new RequestInputError(415);
  const reader = boundedReader(request.body);
  if (!reader) throw new RequestInputError(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { reader.cancel(); throw new RequestInputError(413); }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { reader.releaseLock(); }
}

export async function readLoginInput(request: NextRequest): Promise<unknown> {
  return JSON.parse(await readAuthBody(request, "application/json", 16 * 1024));
}
