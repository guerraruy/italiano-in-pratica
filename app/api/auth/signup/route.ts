import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { registrationInput } from "@/lib/auth/learner-validation";
import { authError, authHeaders, readLoginInput, validAuthOrigin } from "@/lib/auth/http";
import { accountIt } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";

export async function POST(request: NextRequest) {
  if (!validAuthOrigin(request)) return authError(adminIt.origin, 403);
  const limited = await guardAbuse(request, "signup");
  if (limited) return limited;
  let input;
  try { input = registrationInput.safeParse(await readLoginInput(request)); }
  catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); return authError(accountIt.invalid, 400); }
  if (!input.success) return authError(accountIt.invalid, 400);
  try {
    const client = await createClient();
    // No metadata, role, status, redirect or application password persistence.
    const { data, error } = await client.auth.signUp({ email: input.data.email, password: input.data.password });
    if (error?.status === 429) return authError(accountIt.limited, 429);
    if (error && !["user_already_exists", "email_exists"].includes(error.code ?? "")) return authError(accountIt.unavailable, 503);
    // Fail closed if the operator accidentally disables email confirmation.
    if (data.session) {
      await client.auth.signOut({ scope: "local" });
      return authError(accountIt.unavailable, 503);
    }
    // Identical response for a new identity and an already registered address.
    return NextResponse.json({ ok: true }, { status: 202, headers: authHeaders });
  } catch (error) { if (error instanceof RequestInputError) return inputErrorResponse(error); return authError(accountIt.unavailable, 503); }
}
