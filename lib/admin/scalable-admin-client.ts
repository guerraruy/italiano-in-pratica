import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
import type { ValidationIssue } from "@/lib/validation/import-schema";

export class AdminRequestError extends Error {
  constructor(message: string, readonly status: number, readonly issues: ValidationIssue[] = [{ path: "$", message }]) {
    super(message);
  }
}

export async function adminRequest<T>(operation: string, input: unknown, url = "/api/admin/scalable"): Promise<T> {
  return postAdmin<T>(url, JSON.stringify(input), { "x-admin-operation": operation }, operation === "certify" ? 330_000 : 100_000);
}

export async function postAdmin<T>(url: string, body: string, headers: Record<string, string>, timeout = 100_000): Promise<T> {
  let response: Response;
  let data;
  try {
    response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(timeout), headers: { "Content-Type": "application/json", ...headers }, body });
    data = await response.json();
  } catch { throw new AdminRequestError(t.failed, 0); }
  if (!response.ok || data?.success === false) {
    const retry = response.headers.get("Retry-After");
    const message = response.status === 429
      ? retry && /^\d+$/.test(retry) ? `Troppe richieste. Attendi ${retry} secondi prima di riprendere.` : "Troppe richieste. Attendi prima di riprendere."
      : data?.errors?.[0]?.message ?? data?.error ?? t.failed;
    throw new AdminRequestError(message, response.status, response.status === 429 ? undefined : data?.errors);
  }
  return data;
}

// Stop after the in-flight page settles, preserving its committed checkpoint.
// A new user action can resume exceptionally long runs from the last checkpoint.
export async function runAdminPages<T extends { step: number }>(
  start: number, next: (step: number) => Promise<T>, advanced: (page: T) => void,
  done: (page: T) => boolean, stopped: () => boolean,
) {
  let step = start;
  for (let pages = 0; pages < 40 && !stopped(); pages++) {
    const result = await next(step);
    advanced(result);
    if (done(result)) return true;
    if (result.step <= step) break;
    step = result.step;
  }
  return false;
}
