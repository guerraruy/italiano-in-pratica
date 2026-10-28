import "server-only";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const accountStatusSchema = z.object({
  role: z.enum(["student", "admin"]),
  approval_status: z.enum(["pending", "approved", "rejected", "suspended"]),
  email_verified: z.boolean(),
}).strict();

export class AuthorizationError extends Error {
  constructor(public readonly status: 401 | 403 | 503) {
    super(status === 401 ? "Accedi per continuare." : status === 403
      ? "Non hai i permessi per questa operazione."
      : "Impossibile verificare i permessi. Riprova più tardi.");
    this.name = "AuthorizationError";
  }
}

// getUser validates with Auth; never authorize from getSession or signup/JWT metadata.
// Keep the same request-scoped client for the subsequent RLS-protected status read.
async function authenticatedContext() {
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error) {
      if (error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403) return null;
      throw new AuthorizationError(503);
    }
    return data.user ? { client, user: data.user } : null;
  } catch (error) {
    if (error instanceof AuthorizationError) throw error;
    throw new AuthorizationError(503);
  }
}

export async function getCurrentUser() {
  return (await authenticatedContext())?.user ?? null;
}

export async function getCurrentAccount() {
  const context = await authenticatedContext();
  if (!context) return null;
  try {
    const { data, error } = await context.client.rpc("get_my_account_status");
    if (error) throw new AuthorizationError(503);
    const parsed = z.array(accountStatusSchema).max(1).safeParse(data);
    if (!parsed.success) throw new AuthorizationError(503);
    if (!parsed.data[0]) throw new AuthorizationError(403);
    return { user: context.user, status: parsed.data[0] };
  } catch (error) {
    if (error instanceof AuthorizationError) throw error;
    throw new AuthorizationError(503);
  }
}

async function requireRole(role: "student" | "admin") {
  const account = await getCurrentAccount();
  if (!account) throw new AuthorizationError(401);
  if (account.status.role !== role || account.status.approval_status !== "approved" ||
      !account.status.email_verified || !account.user.email_confirmed_at) {
    throw new AuthorizationError(403);
  }
  return account;
}

export async function requireAdmin() { return requireRole("admin"); }
export async function requireApprovedLearner() { return requireRole("student"); }
