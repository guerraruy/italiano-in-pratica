import "server-only";
import { nativeAdminEnabled } from "./scalable-transport";
import { z } from "zod";
import { AuthorizationError, requireAdmin } from "@/lib/auth/authorization";

const quizSchema = z.object({ id: z.uuid(), title: z.string(), primary_category: z.string().optional() });
const editionSchema = z.object({ id: z.uuid(), quiz_id: z.uuid(), number: z.number().int(), display_name: z.string().nullable().optional(), visibility: z.enum(["published", "unpublished", "archived"]) });
const draftSchema = z.object({ id: z.uuid(), edition_id: z.uuid(), number: z.number().int() });

export async function getAdminCatalog() {
  const { client } = await requireAdmin();
  try {
    // Explicit metadata projection: no keys, questions, imports or learner data.
    const read = async (table: string, fields: string, order: string) => {
      const rows: unknown[] = [];
      for (let offset = 0; ; offset += 1000) {
        let query = client.from(table).select(fields).order(order).range(offset, offset + 999);
        if (table === "edition_revisions") query = query.eq("status", "draft");
        const { data, error } = await query;
        if (error || !data) throw new AuthorizationError(503);
        rows.push(...data);
        if (data.length < 1000) return rows;
      }
    };
    const quizzes = z.array(quizSchema).parse(await read("quizzes", "id,title,primary_category", "id"));
    const editions = z.array(editionSchema).parse(await read("quiz_editions", "id,quiz_id,number,visibility,display_name", "id"));
    const drafts = z.array(draftSchema).parse(await read("edition_revisions", "id,edition_id,number", "id"));
    const disposable = new Set<string>();
    if (nativeAdminEnabled()) {
      const published = new Set(editions.filter(e => e.visibility === "published").map(e => e.id));
      const targets = drafts.filter(d => published.has(d.edition_id)).map(d => d.id);
      for (let start = 0; start < targets.length; start += 100) {
        const { data, error } = await client.rpc("admin_discardable_drafts", { targets: targets.slice(start, start + 100) });
        // Keep ordinary administration available during a staged rollout.
        if (error) break;
        for (const id of z.array(z.uuid()).parse(data)) disposable.add(id);
      }
    }
    const latestDraft = new Map<string, string>();
    for (const draft of drafts.sort((a, b) => a.number - b.number)) latestDraft.set(draft.edition_id, draft.id);
    return quizzes.map((quiz) => ({
      id: quiz.id, title: quiz.title, category: quiz.primary_category,
      editions: editions.filter((edition) => edition.quiz_id === quiz.id).sort((a, b) => a.number - b.number).map((edition) => {
        const draftId = latestDraft.get(edition.id) ?? null;
        return {
          displayName: edition.display_name, id: edition.id, number: edition.number, visibility: edition.visibility,
          hasDraft: draftId !== null, draftId,
          ...(draftId && disposable.has(draftId) ? { canDiscard: true } : {}),
        };
      }),
    }));
  } catch { throw new AuthorizationError(503); }
}
