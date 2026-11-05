import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentAccount, AuthorizationError } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { guardAbuse } from "@/lib/abuse/limits";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { beginErasure, completeErasure, verifyErasurePassword } from "@/lib/privacy/erasure";
import { ERASURE_COOKIE, issueReceipt, readReceipt, receiptOptions } from "@/lib/privacy/receipt";
import { privacyIt as t } from "@/lib/strings/privacy-it";

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("prepare"), password: z.string().min(1).max(1024), confirmation: z.literal("ELIMINA") }).strict(),
  z.object({ action: z.literal("complete"), confirmation: z.literal("ELIMINA") }).strict(),
]);

export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(t.denied, 403);
  const limited = await guardAbuse(request, "erase");
  if (limited) return limited;
  try {
    const parsed = inputSchema.safeParse(await readLoginInput(request));
    if (!parsed.success) return authError(t.invalid, 400);
    if (parsed.data.action === "prepare") {
      const account = await getCurrentAccount();
      if (!account) return authError(t.credentials, 401);
      if (account.status.role !== "student" || !account.user.email) return authError(t.denied, 403);
      const userLimited = await guardAbuse(request, "erase", account.user.id);
      if (userLimited) return userLimited;
      const challenge = await verifyErasurePassword(account.user.id, account.user.email, parsed.data.password);
      if (!challenge.verified) return authError(challenge.limited ? "Troppi tentativi. Riprova più tardi." : challenge.unavailable ? t.unavailable : t.credentials,
        challenge.limited ? 429 : challenge.unavailable ? 503 : 401);
      // Validate signing configuration before a durable state mutation.
      issueReceipt(account.user.id, account.user.id);
      const requestId = z.uuid().parse(await beginErasure(account.user.id));
      const response = NextResponse.json({ prepared: true }, { headers: authHeaders });
      response.cookies.set(ERASURE_COOKIE, issueReceipt(account.user.id, requestId), receiptOptions);
      return response;
    }
    const receipt = readReceipt(request.cookies.get(ERASURE_COOKIE)?.value);
    if (!receipt) return authError(t.expired, 401);
    const current = await getCurrentAccount();
    if (current && (current.status.role !== "student" || current.user.id !== receipt.userId)) return authError(t.denied, 403);
    const userLimited = await guardAbuse(request, "erase", receipt.userId);
    if (userLimited) return userLimited;
    if (!await completeErasure(receipt)) return authError(t.unavailable, 503);
    // Auth is already gone. Clear only this browser's auth cookies locally; a
    // provider logout failure cannot undo verified erasure or create a false save.
    const client = await createClient();
    await client.auth.signOut({ scope: "local" });
    const response = NextResponse.json({ ok: true }, { headers: authHeaders });
    // Keep the short-lived signed receipt for lost-response verification/replay.
    // It grants only this exact deletion's completion, never data/history access.
    return response;
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    if (error instanceof AuthorizationError) return authError(error.message, error.status);
    return authError(t.unavailable, 503);
  }
}
