import "server-only";
import { createClient } from "@supabase/supabase-js";
import { AttemptError, attemptMessages } from "@/lib/attempts/errors";

/** Isolated from user cookies. This credential has only the grading RPC grant
 * on application data; it cannot directly read application tables. */
export function createGradingClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new AttemptError(attemptMessages.gradingService, 503);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
