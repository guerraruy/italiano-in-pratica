import { boundedReader, RequestInputError } from "@/lib/abuse/body";
import "server-only";
import { NextRequest } from "next/server";
import { AttemptError, attemptMessages } from "./errors";

export const attemptResponseHeaders = { "Cache-Control": "private, no-store", "Vary": "Cookie, Origin" };

export async function readAttemptInput(request: NextRequest, maxBytes = 64 * 1024): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new AttemptError(attemptMessages.invalid, 415);
  const reader = boundedReader(request.body);
  if (!reader) throw new AttemptError(attemptMessages.invalid);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new AttemptError(attemptMessages.invalid, 413);
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof AttemptError || error instanceof RequestInputError) throw error;
    throw new AttemptError(attemptMessages.invalid);
  } finally { reader.releaseLock(); }
}

export function checkAttemptOrigin(request: NextRequest) {
  // Non-browser callers may omit Origin.
  const origin = request.headers.get("origin");
  // NextURL normalizes loopback IPs to localhost, and its internal hostname
  // may differ behind a proxy. Compare the browser Origin with the actual Host.
  const requestOrigin = new URL(`${request.nextUrl.protocol}//${request.headers.get("host") ?? request.nextUrl.host}`).origin;
  if ((origin && origin !== requestOrigin) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AttemptError(attemptMessages.invalid, 403);
  }
}
