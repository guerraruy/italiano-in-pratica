import "server-only";
import { NextResponse } from "next/server";
import { abuseIt } from "@/lib/strings/abuse-it";

export class RequestInputError extends Error {
  constructor(public readonly status: 400 | 408 | 413 | 415) {
    super(status === 413 ? abuseIt.large : status === 408 ? "La richiesta è scaduta. Riprova." : abuseIt.invalid);
  }
}
export function inputErrorResponse(error: RequestInputError) {
  return NextResponse.json({ error: error.message, success: false, errors: [{ path: "$", message: error.message }], warnings: [] }, {
    status: error.status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie, Origin" },
  });
}
/** A whole-body deadline, not a fresh timer per chunk (slow streams stay bounded). */
export function boundedReader(body: ReadableStream<Uint8Array> | null, milliseconds = 10000) {
  const reader = body?.getReader();
  if (!reader) return undefined;
  const deadline = Date.now() + milliseconds;
  return {
    async read() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) { void reader.cancel().catch(() => {}); throw new RequestInputError(408); }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([reader.read(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => { reject(new RequestInputError(408)); void reader.cancel().catch(() => {}); }, remaining);
        })]);
      } finally { clearTimeout(timer); }
    },
    // Cancellation need not wait for an uncooperative stream source.
    cancel() { void reader.cancel().catch(() => {}); },
    releaseLock() { reader.releaseLock(); },
  };
}
