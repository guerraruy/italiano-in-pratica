import "server-only";
import { ImportError } from "./import";
import { getGroupWorkingSource, getLegacyImportOverview } from "./incremental";
import type { ImportDestination } from "./scalable-import-model";
import { getScalableContext } from "./scalable-imports";
import { incrementalIt } from "@/lib/strings/incremental-it";

export async function readImportDestination(id: string): Promise<ImportDestination> {
  const { group, draftId, revisionId } = await getGroupWorkingSource(id);
  if (group.visibility === "archived" || (!draftId && group.visibility !== "published")) {
    throw new ImportError(incrementalIt.unavailable, 409);
  }
  const native = await getScalableContext(revisionId, true);
  if (native && (native.groupId !== id || native.activeRevisionId !== group.active_revision_id ||
    native.status !== (draftId ? "draft" : "published"))) throw new ImportError(incrementalIt.conflict, 409);
  const base = { id, category: group.category, number: group.number };
  if (native) {
    const { overview } = native;
    return {
      ...base, native, name: overview?.groupName ?? group.display_name ?? native.title,
      active: group.visibility === "published" ? overview?.publication ?? null : null,
      draft: draftId ? { id: draftId, number: overview?.revisionNumber ?? null,
        count: native.copyState === "complete" ? native.questionCount : null,
        lastBatch: overview?.lastBatch?.inserted ?? null } : null,
    };
  }
  const { active, draft } = await getLegacyImportOverview(group.active_revision_id, draftId);
  return {
    ...base, native: null, name: group.display_name ?? draft?.title ?? active?.title ?? group.quizTitle,
    active: group.visibility === "published" ? active : null,
    draft: draft && draftId ? { id: draftId, number: draft.number, count: draft.count, lastBatch: draft.lastBatch ?? null } : null,
  };
}
