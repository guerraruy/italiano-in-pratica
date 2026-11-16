import "server-only";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { z } from "zod";
import { scalablePublicationIt as t } from "@/lib/strings/scalable-publication-it";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";

const targetSchema = z.strictObject({ revisionId: z.uuid(), generation: z.number().int().nonnegative().safe(), activeRevisionId: z.uuid().nullable() });
export type CertificationTarget = z.infer<typeof targetSchema>;
/** Trusted-server composition. No database-owner credentials or activation flag.
 * A future reviewed service transport supplies the permanently closed RPCs.
 * Tests inject the same bounded transport backed by private disposable routines.
 */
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

/** Operational publication stays closed in SQL as well as this bounded adapter. */
export async function publishCertifiedDraft(input: CertificationTarget) {
  const { client } = await requireAdmin();
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) throw new ImportError(t.invalidPublication);
  const { error } = await client.rpc("qs_publish", { input: { ...parsed.data, ruleVersion: "question-storage-v1" } });
  if (error) throw new ImportError(error.code === "40001" ? t.changed : t.inactive, error.code === "40001" ? 409 : 503);
  // Do not claim operational success until the reviewed activation transport exists.
  throw new ImportError(t.inactive, 503);
}
