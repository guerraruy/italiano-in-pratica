import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { emailCallbackPage, emailCallbackResult, readEmailCallbackToken } from "@/lib/auth/email-callback";

export function GET(request: NextRequest) {
  return emailCallbackPage(request, "email");
}

export async function POST(request: NextRequest) {
  try {
    const token = await readEmailCallbackToken(request);
    if (!token) return emailCallbackResult("email", false);
    const client = await createClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: token, type: "email" });
    return emailCallbackResult("email", !error && !!data.user?.email_confirmed_at && !!data.session);
  } catch { return emailCallbackResult("email", false); }
}
