import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { createGradingClient } from "@/lib/supabase/grading";
import type { ErasureReceipt } from "./receipt";

// Independent password challenge: never switch the browser's current identity.
export async function verifyErasurePassword(userId: string, email: string, password: string) {
  const { url, key } = getSupabasePublicConfig();
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return { verified: false, unavailable: !error.status || error.status >= 500, limited: error.status === 429 };
  try { return { verified: data.user?.id === userId, unavailable: false, limited: false }; }
  finally {
    // Revoke only this isolated challenge session; never a different browser user.
    const { error: signOutError } = await client.auth.signOut({ scope: "local" });
    if (signOutError) throw new Error("Challenge cleanup unavailable");
  }
}

export async function beginErasure(userId: string) {
  const { data, error } = await createGradingClient().rpc("begin_account_erasure", { target: userId });
  if (error) throw new Error("Erasure preparation unavailable");
  return data as unknown;
}

export async function completeErasure(receipt: ErasureReceipt, factory = createGradingClient) {
  const client = factory();
  const args = { target: receipt.userId, request_id: receipt.requestId };
  const state = await client.rpc("account_erasure_state", args);
  if (state.error || !["pending", "verify", "completed"].includes(state.data)) return false;
  if (state.data === "pending") {
    // An uncertain/failed response is never sufficient: verification below is
    // required even after a successful Auth response. No Auth-internal SQL writes.
    const result = await client.auth.admin.deleteUser(receipt.userId, false);
    if (result.error && result.error.status !== 404) return false;
  }
  const finished = await client.rpc("finish_account_erasure", args);
  return !finished.error && finished.data === true;
}
