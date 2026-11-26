import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { guardAbuse } from "@/lib/abuse/limits";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
const input = z.object({ email: z.email().max(254) }).strict();
export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(t.unavailable, 403);
  const limited = await guardAbuse(request, "recovery"); if (limited) return limited;
  try {
    const parsed = input.safeParse(await readLoginInput(request));
    if (!parsed.success) return authError("Controlla l’indirizzo email.", 400);
    const client = await createClient();
    // Do not expose user-not-found, throttling or address-specific provider errors.
    // The configured template uses SiteURL and a fixed recovery callback.
    await client.auth.resetPasswordForEmail(parsed.data.email);
    return NextResponse.json({ ok: true }, { status: 202, headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    return authError(t.unavailable, 503);
  }
}
