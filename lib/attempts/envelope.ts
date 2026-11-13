import "server-only";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { z } from "zod";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import type { AttemptFilters } from "./public-attempt";
import type { AttemptSize } from "@/lib/quiz/attempt-size";
import { attemptSizeSchema, selectionFiltersSchema } from "./validation";
import { AttemptError, attemptMessages } from "./errors";

export const ATTEMPT_LIFETIME_SECONDS = 2 * 60 * 60;
const MAX_CONTEXT_BYTES = 2 * 1024 * 1024;
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-iip-session" : "iip-session";
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/",
  // Browser-session cookie: no persistent anonymous identity or guest history.
};
const sessionPattern = /^[a-f0-9]{64}$/;
export function isAnonymousSession(value: string | undefined): value is string { return !!value && sessionPattern.test(value); }
export function newAnonymousSession() { return randomBytes(32).toString("hex"); }

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const envelopeSchema = z.strictObject({
  version: z.literal(1), attemptId: z.uuid(), editionId: z.uuid(), revisionId: z.uuid(),
  learnerId: z.uuid().optional(),
  sessionBinding: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().nonnegative(), expiresAt: z.number().int().positive(),
  filters: selectionFiltersSchema,
  attemptSize: attemptSizeSchema.optional(),
  items: z.array(z.strictObject({ questionId: id, optionIds: z.array(id).min(2).optional() })).min(1),
}).superRefine((data, ctx) => {
  if (new Set(data.items.map((item) => item.questionId)).size !== data.items.length
    || data.items.some((item) => item.optionIds && new Set(item.optionIds).size !== item.optionIds.length)) {
    ctx.addIssue({ code: "custom", message: "Identificatori duplicati." });
  }
});
export type AttemptContext = z.infer<typeof envelopeSchema>;

function signingKey() {
  const secret = process.env.ATTEMPT_SIGNING_SECRET;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new AttemptError(attemptMessages.service, 503);
  return Buffer.from(secret, "hex");
}
function mac(domain: string, data: string) { return createHmac("sha256", signingKey()).update(`${domain}\0${data}`).digest(); }
function sessionBinding(session: string) { return mac("iip-session-v1", session).toString("hex"); }

/** Only trusted start code supplies these IDs; never sign a client-supplied context. */
export function issueAttempt(
  editionId: string, revisionId: string, filters: AttemptFilters, questions: readonly PublicQuestion[], session: string,
  now = Math.floor(Date.now() / 1000),
  learnerId?: string,
  attemptSize?: AttemptSize,
): { envelope: string; context: AttemptContext } {
  if (questions.length > 5000) throw new AttemptError(attemptMessages.capacity, 413);
  if (!isAnonymousSession(session)) throw new AttemptError(attemptMessages.envelope);
  const context = envelopeSchema.parse({
    version: 1, attemptId: randomUUID(), editionId, revisionId, filters,
    ...(learnerId ? { learnerId } : {}),
    ...(attemptSize !== undefined ? { attemptSize } : {}),
    sessionBinding: sessionBinding(session), createdAt: now, expiresAt: now + ATTEMPT_LIFETIME_SECONDS,
    items: questions.map((question) => ({ questionId: question.id,
      ...(question.type === "multiple-choice" ? { optionIds: question.options.map((option) => option.id) } : {}),
    })),
  });
  // A 1,770-question pool otherwise exceeds the existing 64 KiB retry body.
  // Keep old opaque v1 envelopes readable and compress only larger contexts.
  const serialized = Buffer.from(JSON.stringify(context));
  // Compression can hide an oversized context behind a small retry request.
  // Never issue an envelope that the bounded verifier cannot read.
  if (serialized.length > MAX_CONTEXT_BYTES) throw new AttemptError(attemptMessages.invalid, 413);
  const payload = serialized.length > 32 * 1024 ? `z_${deflateRawSync(serialized).toString("base64url")}` : serialized.toString("base64url");
  return { context, envelope: `${payload}.${mac("iip-attempt-v1", payload).toString("base64url")}` };
}

/** Verify before using ANY context field, including edition/revision/question IDs.
 * Does not re-resolve catalog visibility: pinned attempts survive changes until expiry.
 */
export function verifyAttempt(envelope: string, session: string | undefined, now = Math.floor(Date.now() / 1000)): AttemptContext {
  const invalid = () => new AttemptError(attemptMessages.envelope);
  if (!isAnonymousSession(session) || typeof envelope !== "string") throw invalid();
  const parts = envelope.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) throw invalid();
  const expected = mac("iip-attempt-v1", parts[0]);
  const signature = Buffer.from(parts[1], "base64url");
  if (signature.toString("base64url") !== parts[1] || signature.length !== expected.length || !timingSafeEqual(expected, signature)) throw invalid();
  let context: AttemptContext;
  try {
    // Authenticate first. No unauthenticated compressed data is inflated.
    const json = parts[0].startsWith("z_")
      ? inflateRawSync(Buffer.from(parts[0].slice(2), "base64url"), { maxOutputLength: MAX_CONTEXT_BYTES })
      : Buffer.from(parts[0], "base64url");
    context = envelopeSchema.parse(JSON.parse(json.toString("utf8")));
  }
  catch { throw invalid(); }
  if (context.createdAt > now || context.expiresAt <= now || context.expiresAt - context.createdAt !== ATTEMPT_LIFETIME_SECONDS
    || !timingSafeEqual(Buffer.from(context.sessionBinding, "hex"), Buffer.from(sessionBinding(session), "hex"))) throw invalid();
  return context;
}
