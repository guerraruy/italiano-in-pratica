import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { learnerCredentials } from "@/lib/auth/learner-validation";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { accountIt } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";

export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
  const limited = await guardAbuse(request, "login");
  if (limited) return limited;
  let input;
  try { input = learnerCredentials.safeParse(await readLoginInput(request)); }
  catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); return authError(accountIt.invalid, 400); }
  if (!input.success) return authError(accountIt.invalid, 400);
  try {
    const client = await createClient();
    const { error } = await client.auth.signInWithPassword(input.data);
    if (error) return authError(error.status === 429 ? accountIt.limited : error.status && error.status < 500 ? accountIt.credentials : accountIt.unavailable,
      error.status === 429 ? 429 : error.status && error.status < 500 ? 401 : 503);
    try {
      const account = await getCurrentAccount(client);
      if (!account?.status.email_verified || !account.user.email_confirmed_at) {
        await client.auth.signOut({ scope: "local" });
        return authError(accountIt.credentials, 401);
      }
    } catch {
      await client.auth.signOut({ scope: "local" });
      return authError(accountIt.unavailable, 503);
    }
    // Authentication grants no approval. Protected operations keep their own guards.
    return NextResponse.json({ ok: true }, { headers: authHeaders });
  } catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); return authError(accountIt.unavailable, 503); }
}
