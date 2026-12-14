import "server-only";
import { getScalableContext, openAdminValue, sealAdminValue } from "./scalable-imports";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { getDraftPreview, getPublishedRevisionPreview, ImportError, importSource } from "@/lib/admin/import";
import { getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { incrementalIt as t } from "@/lib/strings/incremental-it";

/** Shared source choice for append previews and structural coverage downloads. */
export async function getGroupWorkingSource(id: string) {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid);
  const group = await getEditionMetadata(id);
  const { data: drafts, error } = await client.from("edition_revisions").select("id").eq("edition_id", id).eq("status", "draft").limit(2);
  if (error || !drafts) throw new ImportError(t.unavailable, 503);
  if (drafts.length > 1) throw new ImportError(t.ambiguous, 409);
  const revisionId = drafts[0]?.id ?? group.active_revision_id;
  if (!revisionId) throw new ImportError(t.unavailable, 409);
  return { group, drafts, draftId: drafts[0]?.id as string | undefined, revisionId: revisionId as string };
}

export async function getLegacyImportOverview(activeId: string | null, draftId?: string) {
  const { client } = await requireAdmin();
  async function facts(id: string) {
    const [{ data, error }, { count, error: countError }] = await Promise.all([
      client.from("edition_revisions").select("title,number,incremental_imports").eq("id", id).single(),
      client.from("revision_questions").select("question_id", { count: "exact", head: true }).eq("revision_id", id),
    ]);
    if (error || countError || count === null || !data) throw new ImportError(t.unavailable, 503);
    const batches = z.array(z.object({ count: z.number().int().positive() })).safeParse(data.incremental_imports);
    return { title: String(data.title), number: Number(data.number), count, lastBatch: batches.success ? batches.data.at(-1)?.count : undefined };
  }
  const [active, draft] = await Promise.all([activeId ? facts(activeId) : null, draftId ? facts(draftId) : null]);
  return { active, draft };
}

export async function previewIncremental(id: string, raw: string, source: unknown) {
  await requireAdmin();
  if (!importSource.safeParse(source).success) throw new ImportError(t.invalid);
  const { group, drafts, revisionId } = await getGroupWorkingSource(id);
  if (group.visibility === "archived" || (!drafts.length && group.visibility !== "published")) throw new ImportError(t.unavailable, 409);
  if (await getScalableContext(revisionId)) throw new ImportError("Apri le domande del gruppo per preparare la bozza e verificare il lotto in pagine.", 409);
  const target = drafts.length ? await getDraftPreview(revisionId) : await getPublishedRevisionPreview(revisionId);
  if (target.editionId !== id || target.activeRevisionId !== group.active_revision_id) throw new ImportError(t.conflict, 409);
  const proposal = mergeIncremental(target.data, raw);
  if (!proposal.success) return proposal;
  // Bound the confirmation to exact bytes, target document, versions and draft choice.
  const fingerprint = createHash("sha256").update(raw, "utf8").digest("hex");
  const token = createHash("sha256").update(JSON.stringify([id, group.updated_at, group.active_revision_id, drafts, target.version, target.data, fingerprint, source])).digest("hex");
  return { ...proposal, token, fingerprint, group, target, draftId: drafts[0]?.id ?? null };
}

const recoveryBinding = z.object({
  groupId: z.uuid(), actor: z.uuid(), origin: importSource, fingerprint: z.string(),
  targetId: z.uuid(), useDraft: z.boolean(), previousMatches: z.number().int().nonnegative(),
});
const auditEntry = z.object({ origin: importSource, actor: z.uuid(), fingerprint: z.string(), count: z.number().int().positive() });

export function legacyAppendRecoveryToken(preview: Awaited<ReturnType<typeof previewIncremental>>, source: unknown, actor: string) {
  if (!preview.success) throw new ImportError(t.invalid);
  const { group, target, draftId, fingerprint } = preview;
  const origin = importSource.parse(source);
  const previousMatches = draftId ? target.audit.incrementalImports.filter(item =>
    item.actor === actor && item.origin === origin && item.fingerprint === fingerprint).length : 0;
  return sealAdminValue("legacy-append-recovery", { groupId: group.id, actor, origin, fingerprint,
    targetId: draftId ?? group.active_revision_id, useDraft: draftId !== null, previousMatches });
}

export async function recoverLegacyAppend(groupId: string, raw: string, source: unknown, token: string) {
  const { client, user } = await requireAdmin();
  const binding = recoveryBinding.safeParse(openAdminValue("legacy-append-recovery", token, true));
  const fingerprint = createHash("sha256").update(raw, "utf8").digest("hex");
  if (!binding.success || binding.data.groupId !== groupId || binding.data.actor !== user.id ||
    binding.data.origin !== source || binding.data.fingerprint !== fingerprint) throw new ImportError(t.conflict, 409);
  const { actor, origin, targetId, useDraft, previousMatches } = binding.data;
  const query = client.from("edition_revisions").select("id,incremental_imports").eq("edition_id", groupId)
    .contains("incremental_imports", [{ actor, origin, fingerprint }]);
  const { data, error } = await query.eq(useDraft ? "id" : "source_revision_id", targetId).limit(2);
  if (error || !data) throw new ImportError(t.unavailable, 503);
  if (data.length > 1) throw new ImportError(t.conflict, 409);
  const revision = data[0];
  if (!revision) return { receipt: null };
  const matches = z.array(auditEntry).parse(revision.incremental_imports).filter(item =>
    item.actor === actor && item.origin === origin && item.fingerprint === fingerprint);
  if (matches.length > previousMatches + 1) throw new ImportError(t.conflict, 409);
  const inserted = matches[previousMatches]?.count;
  return { receipt: inserted === undefined ? null : { id: revision.id as string, inserted } };
}

export async function applyIncremental(id: string, raw: string, source: unknown, token: unknown) {
  const { client } = await requireAdmin();
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw new ImportError(t.invalid);
  const preview = await previewIncremental(id, raw, source);
  if (!preview.success) return preview;
  if (token !== preview.token) throw new ImportError(t.conflict, 409);
  const { data, error } = await client.rpc("append_quiz_questions", {
    group_id: id, expected_group_version: preview.group.updated_at,
    expected_active_revision: preview.group.active_revision_id, target_id: preview.draftId ?? preview.group.active_revision_id,
    expected_target_version: preview.target.version, use_draft: preview.draftId !== null,
    base_document: preview.target.data, merged_document: preview.data,
    origin: source, fingerprint: preview.fingerprint,
  });
  if (error) {
    if (["P0002", "23505", "40P01", "55P03"].includes(error.code)) throw new ImportError(t.conflict, 409);
    throw new ImportError(t.unavailable, 503);
  }
  const result = z.uuid().safeParse(data);
  if (!result.success) throw new ImportError(t.unavailable, 503);
  return { success: true as const, id: result.data, inserted: preview.summary.incoming, total: preview.summary.total };
}
