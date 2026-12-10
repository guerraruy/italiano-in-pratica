import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { emailCallbackPage, emailCallbackResult, readEmailCallbackToken } from "@/lib/auth/email-callback";
import { createRecoveryProof, RECOVERY_COOKIE, recoveryCookieOptions, sessionId } from "@/lib/auth/recovery-proof";
export async function GET(request: NextRequest) {
  const store = await cookies();
  store.set(RECOVERY_COOKIE, "", { ...recoveryCookieOptions, maxAge: 0 });
  return emailCallbackPage(request, "recovery");
}

export async function POST(request: NextRequest) {
  try {
    const token = await readEmailCallbackToken(request);
    if (!token) return emailCallbackResult("recovery", false);
    const store = await cookies();
    store.set(RECOVERY_COOKIE, "", { ...recoveryCookieOptions, maxAge: 0 });
    const client = await createClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: "recovery" });
    const session = data.session && sessionId(data.session.access_token);
    if (error || !data.user?.email_confirmed_at || !session) return emailCallbackResult("recovery", false);
    store.set(RECOVERY_COOKIE, createRecoveryProof(data.user.id, session), recoveryCookieOptions);
    return emailCallbackResult("recovery", true);
  } catch { return emailCallbackResult("recovery", false); }
}
