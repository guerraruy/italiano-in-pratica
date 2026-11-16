import "server-only";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "./import";
import { editionLifecycleIt as t } from "@/lib/strings/edition-lifecycle-it";

export const lifecycleRequest = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("copy"), groupId: z.uuid(), version: z.iso.datetime({ offset: true }), activeRevisionId: z.uuid(), operationId: z.uuid(), number: z.number().int().positive().max(2147483647), title: z.string().trim().min(1).max(200) }),
  z.strictObject({ operation: z.enum(["unpublish", "archive"]), groupId: z.uuid(), version: z.iso.datetime({ offset: true }), activeRevisionId: z.uuid().nullable() }),
]);
const allocation = z.strictObject({ groupId: z.uuid(), revisionId: z.uuid(), state: z.enum(["copying", "complete"]), step: z.number().int().nonnegative().safe(), replayed: z.boolean(), generation: z.number().int().nonnegative().safe().optional() });
export type LifecycleRequest = z.infer<typeof lifecycleRequest>;
/** Owner-test composition only. S-QS-08B supplies the reviewed authenticated transport. */
export async function allocateIndependentGroup(transport: { allocate(input: Omit<Extract<LifecycleRequest, { operation: "copy" }>, "operation">): Promise<unknown> }, input: unknown) {
  const parsed = lifecycleRequest.safeParse(input);
  if (!parsed.success || parsed.data.operation !== "copy") throw new ImportError(t.invalid);
  const { groupId, version, activeRevisionId, operationId, number, title } = parsed.data;
  const request = { groupId, version, activeRevisionId, operationId, number, title };
  const result = allocation.safeParse(await transport.allocate(request));
  if (!result.success) throw new ImportError(t.unavailable, 503);
  return result.data;
}
export async function inspectAllocation(transport: { status(input: { groupId: string; operationId: string }): Promise<unknown> }, input: unknown) {
  const parsed = z.strictObject({ groupId: z.uuid(), operationId: z.uuid() }).safeParse(input);
  if (!parsed.success) throw new ImportError(t.invalid);
  const result = await transport.status(parsed.data);
  if (result === null) return null;
  const decoded = allocation.safeParse(result);
  if (!decoded.success) throw new ImportError(t.unavailable, 503);
  return decoded.data;
}
export async function hasCompanionStorage(client: Awaited<ReturnType<typeof requireAdmin>>["client"], id: string) {
  const { data, error } = await client.rpc("qs_group_has_companions", { target: id });
  if (error?.code === "PGRST202") return false; // Pre-installation legacy behavior only.
  if (error || typeof data !== "boolean") throw new ImportError(t.unavailable, 503);
  return data;
}
/** No request flag, owner credential or injected transport opens an application write. */
export async function manageScalableGroup(input: unknown): Promise<never> {
  await requireAdmin();
  if (!lifecycleRequest.safeParse(input).success) throw new ImportError(t.invalid);
  throw new ImportError(t.inactive, 409);
}
