import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { authHeaders } from "@/lib/auth/http";
import { createRecoveryProof, RECOVERY_COOKIE, recoveryCookieOptions, sessionId } from "@/lib/auth/recovery-proof";
export async function GET(request: NextRequest) {
  const store = await cookies();
  store.set(RECOVERY_COOKIE, "", { ...recoveryCookieOptions, maxAge: 0 });
  const redirect = (ok: boolean) => new NextResponse(null, { status: 303, headers: {
    ...authHeaders, "Referrer-Policy": "no-referrer", Location: ok ? "/nuova-password" : "/password-dimenticata?esito=errore",
  } });
  const p = request.nextUrl.searchParams, token = p.get("token_hash");
  if ([...p.keys()].some(k => !["token_hash", "type"].includes(k)) || p.getAll("token_hash").length !== 1 ||
    p.getAll("type").length !== 1 || p.get("type") !== "recovery" || !token || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) return redirect(false);
  try {
    const client = await createClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: "recovery" });
    const session = data.session && sessionId(data.session.access_token);
    if (error || !data.user?.email_confirmed_at || !session) return redirect(false);
    store.set(RECOVERY_COOKIE, createRecoveryProof(data.user.id, session), recoveryCookieOptions);
    return redirect(true);
  } catch { return redirect(false); }
}
