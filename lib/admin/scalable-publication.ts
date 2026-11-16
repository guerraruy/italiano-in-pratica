import "server-only";
import { nativeAdminRpc } from "./scalable-transport";
import { openAdminValue, sealAdminValue } from "./scalable-imports";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { z } from "zod";
import { scalablePublicationIt as t } from "@/lib/strings/scalable-publication-it";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";

const targetSchema = z.strictObject({ revisionId: z.uuid(), generation: z.number().int().nonnegative().safe(), activeRevisionId: z.uuid().nullable() });
export type CertificationTarget = z.infer<typeof targetSchema>;
/** Shared bounded page composition. Operational calls below use the double-gated
 * service bridge; existing private-contract tests retain the same validator. */
export interface CertificationTransport {
  begin(target: CertificationTarget): Promise<unknown>;
  page(target: Pick<CertificationTarget, "revisionId" | "generation"> & { limit: number }): Promise<CertificationPage>;
  attest(input: Pick<CertificationTarget, "revisionId" | "generation"> & { step: number; limit: number; pageHash: string; errors: ReturnType<typeof validateCertificationPage> }): Promise<unknown>;
}
export async function certifyNextPage(transport: CertificationTransport, input: CertificationTarget, limit = 500) {
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) throw new ImportError(t.invalidPublication);
  const target = parsed.data;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new ImportError(t.invalidPage);
  await transport.begin(target);
  const request = { revisionId: target.revisionId, generation: target.generation, limit };
  const page = await transport.page(request);
  if (page.status !== "running") return page;
  if (!page.pageHash || !/^[a-f0-9]{64}$/.test(page.pageHash)) throw new ImportError(t.certificationUnavailable, 503);
  return transport.attest({ ...request, step: page.step, pageHash: page.pageHash, errors: validateCertificationPage(page) });
}

/** Explicit native publication through the reviewed double-gated service bridge. */
export async function publishCertifiedDraft(input: CertificationTarget) {
  const target = targetSchema.parse(input);
  const result = await nativeAdminRpc("publish", { ...target, ruleVersion: "question-storage-v1" }, z.strictObject({ revisionId: z.uuid(), generation: z.number().int().nonnegative().safe(), publishedAt: z.string() }));
  return { success: true as const, ...result };
}

const integer = z.number().int().nonnegative().safe();
const statusSchema = z.strictObject({
  revisionId: z.uuid(), generation: integer, status: z.enum(["running", "failed", "complete"]), phase: z.string().max(32), step: integer,
  checkedCount: integer, errorCount: integer, errors: z.array(z.strictObject({ error_number: integer, field_path: z.string().max(500), message: z.string().max(500) })).max(100),
  after: integer.nullable(), publishedAt: z.string().nullable(),
});
export async function certificationStatus(input: unknown) {
  const target = z.strictObject({ revisionId: z.uuid(), generation: integer, cursor: z.string().max(32768).nullable().optional() }).parse(input);
  const { user } = await requireAdmin();
  let after = 0;
  if (target.cursor) {
    const proof = z.strictObject({ actor: z.uuid(), revisionId: z.uuid(), generation: integer, after: integer }).parse(openAdminValue("cert-errors", target.cursor));
    if (proof.actor !== user.id || proof.revisionId !== target.revisionId || proof.generation !== target.generation) throw new ImportError(t.changed, 409);
    after = proof.after;
  }
  const result = await nativeAdminRpc("cert-status", { revisionId: target.revisionId, generation: target.generation, after }, statusSchema);
  return { ...result, after: undefined, cursor: result.after === null ? null : sealAdminValue("cert-errors", { actor: user.id, revisionId: target.revisionId, generation: target.generation, after: result.after }) };
}
export async function certifyNativePage(input: unknown) {
  const target = targetSchema.parse(input);
  const progress = z.object({ step: integer, status: z.enum(["running", "failed", "complete"]).optional(), replayed: z.boolean().optional() });
  const pageSchema = z.object({ status: z.enum(["running", "failed", "complete"]), step: integer,
    phase: z.enum(["header", "declarations", "questions", "coverage"]).optional(), pageHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    items: z.array(z.object({ key: z.unknown(), document: z.unknown() })).max(500).optional(), cursor: z.unknown().optional(), exhausted: z.boolean().optional(), errors: integer.optional(),
  });
  await certifyNextPage({
    begin: request => nativeAdminRpc("cert-begin", request, progress),
    page: request => nativeAdminRpc("cert-page", request, pageSchema),
    attest: request => nativeAdminRpc("cert-attest", request, progress),
  }, target);
  return certificationStatus({ revisionId: target.revisionId, generation: target.generation });
}
