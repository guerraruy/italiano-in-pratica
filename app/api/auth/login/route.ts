import { abuseIt } from "@/lib/strings/abuse-it";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { adminIt } from "@/lib/strings/admin-it";

const credentials = z.object({ email: z.email().max(254), password: z.string().min(1).max(1024) }).strict();

export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
  const limited = await guardAbuse(request, "login");
  if (limited) return limited;
  let input;
  try { input = credentials.safeParse(await readLoginInput(request)); }
  catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); return authError(adminIt.invalid, 400); }
  if (!input.success) return authError(adminIt.invalid, 400);
  try {
    const client = await createClient();
    const { error } = await client.auth.signInWithPassword(input.data);
    if (error) return authError(error.status === 429 ? abuseIt.limited : error.status && error.status < 500 ? adminIt.credentials : adminIt.unavailable, error.status === 429 ? 429 : error.status && error.status < 500 ? 401 : 503);
    try { await requireAdmin(client); }
    catch (error) {
      await client.auth.signOut({ scope: "local" });
      throw error;
    }
    // Never return the Auth response, tokens, profile, or a caller-selected redirect.
    return NextResponse.json({ ok: true }, { headers: authHeaders });
  } catch (error) {
    const status = error instanceof AuthorizationError ? error.status : 503;
    return authError(status === 401 ? adminIt.expired : status === 403 ? adminIt.denied : adminIt.unavailable, status);
  }
}
