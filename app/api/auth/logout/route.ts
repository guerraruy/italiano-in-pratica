import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authError, authHeaders, validAuthOrigin } from "@/lib/auth/http";
import { adminIt } from "@/lib/strings/admin-it";

export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
  try {
    // Also allow denied/expired accounts to clear their own local session.
    const client = await createClient();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) return authError(adminIt.signOutFailed, 503);
    return NextResponse.json({ ok: true }, { headers: authHeaders });
  } catch { return authError(adminIt.signOutFailed, 503); }
}
