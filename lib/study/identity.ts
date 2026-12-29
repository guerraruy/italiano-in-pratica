import "server-only";
import { cache } from "react";
import { createHash } from "node:crypto";
import { getCurrentAccount } from "@/lib/auth/authorization";
import type { ProgressSource } from "./progress";

type Account = NonNullable<Awaited<ReturnType<typeof getCurrentAccount>>>;
export function canSync(account: Account) {
  return account.status.email_verified && !!account.user.email_confirmed_at && account.status.approval_status === "approved";
}
// Pin an open page to its original account even if another tab changes cookies.
export const studyOwner = (id: string) => createHash("sha256").update("study-page:" + id).digest("hex");

// React cache is scoped to the current Server Component request.
export const pageAccount = cache(() => getCurrentAccount());

export async function progressIdentity(): Promise<{ source: ProgressSource; owner?: string }> {
  const account = await pageAccount().catch(() => undefined);
  if (account === null) return { source: "guest" };
  if (account && canSync(account)) return { source: "account", owner: studyOwner(account.user.id) };
  return { source: "session" };
}
