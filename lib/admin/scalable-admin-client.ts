import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
import type { ValidationIssue } from "@/lib/validation/import-schema";

export class AdminRequestError extends Error {
  constructor(message: string, readonly status: number, readonly issues: ValidationIssue[] = [{ path: "$", message }],
    readonly retryAt?: number, readonly code?: string) {
    super(message);
  }
}

export async function adminRequest<T>(operation: string, input: unknown, url = "/api/admin/scalable", signal?: AbortSignal): Promise<T> {
  return postAdmin<T>(url, JSON.stringify(input), { "x-admin-operation": operation }, operation === "certify" ? 330_000 : 100_000, signal);
}

export function retryDuration(seconds: number) {
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function retryDeadline(header: string | null) {
  const now = Date.now();
  const deadline = header && /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header ?? "");
  return Math.max(now + 1000, Number.isSafeInteger(deadline) ? deadline : now + 10_000);
}

export async function postAdmin<T>(url: string, body: string, headers: Record<string, string>, timeout = 100_000, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  let response: Response;
  try {
    const deadline = AbortSignal.timeout(timeout);
    response = await fetch(url, { method: "POST", signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: { "Content-Type": "application/json", ...headers }, body });
  } catch {
    signal?.throwIfAborted();
    throw new AdminRequestError(t.failed, 0);
  }
  if (response.status === 429) {
    const retryAt = retryDeadline(response.headers.get("Retry-After"));
    throw new AdminRequestError(`Troppe richieste. Attendi ${retryDuration(Math.ceil((retryAt - Date.now()) / 1000))} prima di riprendere.`, 429, undefined, retryAt);
  }
  let data;
  try { data = await response.json(); }
  catch {
    signal?.throwIfAborted();
    throw new AdminRequestError(t.failed, response.ok ? 0 : response.status);
  }
  if (!response.ok || data?.success === false) {
    const message = data?.errors?.[0]?.message ?? data?.error ?? t.failed;
    throw new AdminRequestError(message, response.status, data?.errors, undefined, data?.code);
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
