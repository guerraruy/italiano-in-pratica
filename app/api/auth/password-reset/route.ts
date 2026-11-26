import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeLimit, guardAbuse } from "@/lib/abuse/limits";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { resetPasswordInput } from "@/lib/auth/learner-validation";
import { readRecoveryProof, RECOVERY_COOKIE, recoveryCookieOptions, RECOVERY_SECONDS, sessionId } from "@/lib/auth/recovery-proof";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
const input = resetPasswordInput;
export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(t.unavailable, 403);
  const limited = await guardAbuse(request, "recovery"); if (limited) return limited;
  const store = await cookies();
  const clear = () => store.set(RECOVERY_COOKIE, "", { ...recoveryCookieOptions, maxAge: 0 });
  try {
    const parsed = input.safeParse(await readLoginInput(request));
    if (!parsed.success) return authError("Controlla la nuova password e la conferma.", 400);
    const proof = readRecoveryProof(store.get(RECOVERY_COOKIE)?.value);
    if (!proof) { clear(); return authError(t.invalid, 401); }
    const client = await createClient();
    const { data: user, error } = await client.auth.getUser();
    const { data: session } = await client.auth.getSession();
    if (error || !user.user?.email_confirmed_at || user.user.id !== proof.user ||
      !session.session || sessionId(session.session.access_token) !== proof.session) { clear(); return authError(t.invalid, 401); }
    // Atomic cross-instance single-use guard; no new schema or Auth bypass.
    if (await consumeLimit("recovery-proof", proof.nonce, [[1, RECOVERY_SECONDS]])) { clear(); return authError(t.invalid, 401); }
    clear(); // A failed provider update requires a new email; never replay a proof.
    const updated = await client.auth.updateUser({ password: parsed.data.password });
    if (updated.error) return authError(t.invalid, 400);
    await client.auth.signOut({ scope: "global" });
    return NextResponse.json({ ok: true }, { headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    return authError(t.unavailable, 503);
  }
}
