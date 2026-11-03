import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authHeaders } from "@/lib/auth/http";

function result(success: boolean) {
  // Relative, fixed destinations; never echo a query, Auth error, code or token.
  return new NextResponse(null, { status: 303, headers: {
    ...authHeaders, "Referrer-Policy": "no-referrer",
    Location: success ? "/account?verifica=ok" : "/verifica-email?esito=errore",
  } });
}
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const token = params.get("token_hash");
  if ([...params.keys()].some(key => !["token_hash", "type"].includes(key)) ||
      params.getAll("token_hash").length !== 1 || params.getAll("type").length !== 1 ||
      params.get("type") !== "email" || !token || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) return result(false);
  try {
    const client = await createClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: "email" });
    if (error || !data.user?.email_confirmed_at || !data.session) return result(false);
    return result(true);
  } catch { return result(false); }
}
