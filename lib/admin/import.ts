import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { validateQuizJson, type QuizImportV1 } from "@/lib/validation/import-schema";
import { importIt as t } from "@/lib/strings/import-it";

export class ImportError extends Error {
  constructor(message: string, public readonly status = 400, public readonly path = "$") { super(message); }
}
export const importAction = z.enum(["new-edition", "draft-revision"]);
export const importSource = z.enum(["paste", "file"]);

export async function saveImport(raw: string, action: unknown, source: unknown) {
  const { client } = await requireAdmin();
  const parsedAction = importAction.safeParse(action);
  const parsedSource = importSource.safeParse(source);
  if (!parsedAction.success || !parsedSource.success) throw new ImportError(t.invalid);
  const validated = validateQuizJson(raw, { mode: "draft" });
  if (!validated.success) return validated;
  const { data, error } = await client.rpc("import_quiz_draft", {
    document: validated.data, import_action: parsedAction.data, origin: parsedSource.data,
    fingerprint: createHash("sha256").update(raw, "utf8").digest("hex"),
  });
  if (error) {
    if (error.code === "23505") throw new ImportError(t.conflict, 409, "edition.number");
    if (error.code === "P0002") throw new ImportError(t.missing, 409, "edition.number");
    if (error.code === "P0003") throw new ImportError(t.metadata, 409, "quiz");
    throw new ImportError(t.unavailable, 503);
  }
  const id = z.uuid().safeParse(data);
  if (!id.success) throw new ImportError(t.unavailable, 503);
  // Full validated imports/keys never leave this mutation response.
  return { success: true as const, id: id.data, warnings: validated.warnings };
}

export async function getDraftPreview(id: string) {
  return getRevisionPreview(id, "draft");
}

export async function getPublishedRevisionPreview(id: string) {
  return getRevisionPreview(id, "published");
}

async function getRevisionPreview(id: string, status: "draft" | "published") {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.previewFailed, 404);
  const { data: revision, error } = await client.from("edition_revisions")
    .select("id,edition_id,number,title,settings,filters,import_origin,import_fingerprint,updated_at,created_at,published_at,edited_by,source_revision_id,incremental_imports")
    .eq("id", id).eq("status", status).maybeSingle();
  if (error) throw new ImportError(t.previewFailed, 503);
  if (!revision) throw new ImportError(t.previewFailed, 404);
  const { data: edition } = await client.from("quiz_editions").select("quiz_id,number,active_revision_id").eq("id", revision.edition_id).single();
  const { data: quiz } = await client.from("quizzes").select("slug,title,description,level").eq("id", edition?.quiz_id).single();
  if (!edition || !quiz) throw new ImportError(t.previewFailed, 503);
  const questions: QuizImportV1["questions"] = [];
  const positions = new Map<string, number>();
  // PostgREST caps rows at 1,000; page both stores for the 5,000-item contract.
  for (let offset = 0; ; offset += 1000) {
    const [{ data: rows, error: questionError }, { data: keys, error: keyError }] = await Promise.all([
      client.from("revision_questions").select("question_id,position,type,prompt,metadata,options").eq("revision_id", id).order("question_id").range(offset, offset + 999),
      client.from("revision_answer_keys").select("question_id,correct_option_id,accepted_answers,explanation").eq("revision_id", id).order("question_id").range(offset, offset + 999),
    ]);
    if (questionError || keyError || !rows || !keys || rows.length !== keys.length) throw new ImportError(t.previewFailed, 503);
    rows.forEach((row, index) => {
      const key = keys[index];
      positions.set(row.question_id, row.position);
      if (row.question_id !== key.question_id) throw new ImportError(t.previewFailed, 503);
      questions.push({ id: row.question_id, type: row.type, prompt: row.prompt, ...(Object.keys(row.metadata).length ? { metadata: row.metadata } : {}),
        ...(row.type === "multiple-choice" ? { options: row.options, correctOptionId: key.correct_option_id } : { acceptedAnswers: key.accepted_answers }),
        ...(key.explanation === null ? {} : { explanation: key.explanation }),
      } as QuizImportV1["questions"][number]);
    });
    if (rows.length < 1000) break;
  }
  // Restore imported order after matching the two stores by stable ID.
  questions.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
  const result = validateQuizJson(JSON.stringify({ schemaVersion: 1,
    quiz: { slug: quiz.slug, title: quiz.title, ...(quiz.description === null ? {} : { description: quiz.description }), ...(quiz.level === null ? {} : { level: quiz.level }) },
    edition: { number: edition.number, title: revision.title, settings: revision.settings }, filters: revision.filters, questions,
  }), { mode: "draft" });
  if (!result.success) throw new ImportError(t.previewFailed, 503);
  const { data: current, error: currentError } = await client.from("edition_revisions").select("updated_at,status").eq("id", id).single();
  if (currentError || current?.status !== status || current.updated_at !== revision.updated_at) throw new ImportError(t.previewFailed, 409);
  return { ...result, editionId: revision.edition_id as string, audit: { incrementalImports: revision.incremental_imports as Array<{ origin: string; fingerprint: string; count: number; actor: string; at: string }>, createdAt: revision.created_at as string, publishedAt: revision.published_at as string | null, editedBy: revision.edited_by as string | null, sourceRevisionId: revision.source_revision_id as string | null }, version: revision.updated_at, activeRevisionId: edition.active_revision_id as string | null, revisionNumber: revision.number, origin: revision.import_origin, fingerprint: revision.import_fingerprint };
}
