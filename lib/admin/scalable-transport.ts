import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { createGradingClient } from "@/lib/supabase/grading";
import { ImportError } from "./import";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";

export const transportOperations = ["begin", "recover", "copy", "append", "edit", "allocate", "allocation-status", "cert-begin", "cert-page", "cert-attest", "cert-status", "publish", "unpublish", "archive", "delete", "capability"] as const;
export type TransportOperation = typeof transportOperations[number];
export const nativeAdminEnabled = () => process.env.SCALABLE_ADMIN_TRANSPORT_ENABLED === "1";
export function transportFailure(code: string): never {
  if (code === "42501") throw new ImportError("Non hai i permessi per questa operazione.", 403);
  if (code === "55000") throw new ImportError(t.inactive, 409);
  if (code === "55006") throw new ImportError("Completa la copia in corso prima di modificare il gruppo.", 409);
  if (["40001", "23505", "40P01", "55P03", "P0002"].includes(code)) throw new ImportError(t.conflict, 409);
  if (["22023", "23514", "22P02", "22003"].includes(code)) throw new ImportError(t.invalid, 422);
  if (code === "54000") throw new ImportError(t.large, 413);
  throw new ImportError(t.failed, 503);
}
/** Called only with server-validated intent. Browser operation dispatch is separate;
 * cert-attest is never an HTTP operation and actor always comes from verified Auth. */
export async function nativeAdminRpc<T>(operation: TransportOperation, input: object, schema: z.ZodType<T>): Promise<T> {
  const { user } = await requireAdmin();
  if (!nativeAdminEnabled()) throw new ImportError(t.inactive, 409);
  // Per RPC, not per workflow: 60s SQL + pool/transport margin. This bounds
  // response delivery too; HTTP abort does not establish database cancellation.
  const { data, error } = await createGradingClient().rpc("qs_admin_transport", { actor_id: user.id, operation, input })
    .abortSignal(AbortSignal.timeout(80_000));
  if (error) transportFailure(error.code);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ImportError(t.failed, 503);
  return parsed.data;
}
/** Initialization uses the same verified actor, server gate and service-only role. */
export async function initializeNativeAdmin(operation: "import" | "adopt", input: object) {
  const { user } = await requireAdmin();
  if (!nativeAdminEnabled()) throw new ImportError(t.inactive, 409);
  const { data, error } = await createGradingClient().rpc("qs_admin_initialize", { actor_id: user.id, operation, input })
    .abortSignal(AbortSignal.timeout(80_000));
  if (error) transportFailure(error.code);
  const result = z.object({ revisionId: z.uuid(), generation: z.number().int().nonnegative().safe() }).safeParse(data);
  if (!result.success) throw new ImportError(t.failed, 503);
  return result.data;
}
export async function nativeAdminAvailable() {
  if (!nativeAdminEnabled()) return false;
  try { return (await nativeAdminRpc("capability", {}, z.strictObject({ enabled: z.literal(true) }))).enabled; }
  catch (error) { if (error instanceof ImportError && [409, 503].includes(error.status)) return false; throw error; }
}
const integer = z.number().int().nonnegative().safe();
export const progressSchema = z.object({ revisionId: z.uuid(), state: z.enum(["copying", "complete"]), step: integer, generation: integer, processed: integer.optional(), replayed: z.boolean().optional() });
export const mutationResultSchema = z.strictObject({ revisionId: z.uuid(), generation: integer, inserted: integer, replayed: z.boolean() });
export function boundedAdminResponse(value: unknown, budget: number) {
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, "utf8") > budget) throw new ImportError(t.large, 413);
  return serialized;
}
