import "server-only";
import { nativeAdminEnabled, nativeAdminAvailable, initializeNativeAdmin } from "./scalable-transport";
import { applyPromptProposals, promptProposals, PROMPT_RULE_VERSION } from "@/lib/quiz/prompt-normalization";
import { createHmac, timingSafeEqual } from "node:crypto";
import { prepareSubtopicImport, type ImportConversion } from "./subtopic-import";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { validateRevisionJson, type QuizImportV1 } from "@/lib/validation/import-schema";
import { importIt as t } from "@/lib/strings/import-it";

export class ImportError extends Error {
  constructor(message: string, public readonly status = 400, public readonly path = "$", public readonly code?: "preview-expired") { super(message); }
}
export const importAction = z.enum(["new-edition", "draft-revision"]);
export const importSource = z.enum(["paste", "file"]);

function previewToken(raw: string, action: unknown, source: unknown, conversion: ImportConversion | undefined, expires: number, simplify = false, discardCount = 0) {
  const key = process.env.ATTEMPT_SIGNING_SECRET;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new ImportError(t.unavailable, 503);
  return `${expires}.${createHmac("sha256", Buffer.from(key, "hex")).update("iip-import-preview-v1\0").update(JSON.stringify([raw, action, source, conversion ?? null, expires, simplify, PROMPT_RULE_VERSION, ...(discardCount ? [discardCount] : [])])).digest("hex")}`;
}
async function processImport(raw: string, action: unknown, source: unknown, options: { preview?: boolean; conversion?: ImportConversion; token?: string | null; simplify?: boolean; recover?: boolean } = {}) {
  const { client, user } = await requireAdmin();
  const parsedAction = importAction.safeParse(action);
  const parsedSource = importSource.safeParse(source);
  if (!parsedAction.success || !parsedSource.success) throw new ImportError(t.invalid);
  let validated = prepareSubtopicImport(raw, options.conversion);
  if (!validated.success) return validated;
  const proposals = promptProposals(validated.data.questions);
  const needsPreview = options.simplify || validated.data.questions.some(q => q.metadata?.subtopic !== undefined);
  if (options.simplify) {
    const transformed = validateRevisionJson(JSON.stringify(applyPromptProposals(validated.data)), { mode: "draft" });
    if (!transformed.success) return transformed;
    validated = { ...validated, data: transformed.data, warnings: transformed.warnings };
  }
  const intent = { document: validated.data, action: parsedAction.data,
    origin: parsedSource.data, fingerprint: createHash("sha256").update(raw, "utf8").digest("hex") };
  if (!options.preview && options.recover && intent.action === "new-edition") {
    let receipt;
    if (nativeAdminEnabled()) {
      if (!await nativeAdminAvailable()) throw new ImportError(t.unavailable, 503);
      const { data, error } = await client.rpc("qs_admin_metadata", { input: { kind: "initial-import-receipt", intent } });
      if (error) throw new ImportError(t.unavailable, 503);
      receipt = data;
    } else {
      // The legacy transaction reserves the original slug and group number.
      // Match its first revision and recorded provenance without reading content.
      const { data, error } = await client.from("edition_revisions")
        .select("id,quiz_editions!inner(number,quizzes!inner(slug))")
        .eq("quiz_editions.quizzes.slug", intent.document.quiz.slug)
        .eq("quiz_editions.number", intent.document.edition.number).eq("number", 1)
        .eq("import_origin", intent.origin).eq("import_fingerprint", intent.fingerprint)
        .eq("edited_by", user.id).maybeSingle();
      if (error) throw new ImportError(t.unavailable, 503);
      receipt = data?.id;
    }
    if (receipt) return { success: true as const, id: z.uuid().parse(receipt), warnings: validated.warnings };
  }
  // A full replacement allocates a new draft UUID. A proof issued before
  // disposal must not authorize creating the same draft again.
  let discardCount = 0;
  if (intent.action === "draft-revision" && nativeAdminEnabled()) {
    const { data, error } = await client.rpc("draft_discard_count", {
      slug_value: intent.document.quiz.slug, group_number: intent.document.edition.number,
    });
    if (error || !Number.isSafeInteger(data) || data < 0) throw new ImportError(t.unavailable, 503);
    discardCount = data;
  }
  if (needsPreview || options.preview) {
    const { data: target, error: targetError } = await client.from("quizzes").select("primary_category").eq("slug", validated.data.quiz.slug).maybeSingle();
    if (targetError) throw new ImportError(t.unavailable, 503);
    if (target && target.primary_category !== primaryCategory(validated.data.questions[0].metadata)) throw new ImportError(t.metadata, 409, "conversion.destination");
  }
  if (options.preview) return { success: true as const, preview: true as const, data: validated.data, report: validated.report,
    warnings: validated.warnings, proposals, simplified: options.simplify ?? false, token: previewToken(raw, action, source, options.conversion, Math.floor(Date.now() / 1000) + 600, options.simplify, discardCount) };
  if (needsPreview || discardCount) {
    const token = options.token ?? "";
    const expires = Number(token.split(".")[0]);
    const message = "Apri una nuova anteprima e conferma le scelte di importazione prima di salvare.";
    if (!/^\d{10}\.[a-f0-9]{64}$/.test(token) || expires > Date.now() / 1000 + 600
      || !timingSafeEqual(Buffer.from(token), Buffer.from(previewToken(raw, action, source, options.conversion, expires, options.simplify, discardCount)))) throw new ImportError(message, 422);
    if (expires <= Date.now() / 1000) throw new ImportError(message, 422, "$", "preview-expired");
  }
  if (nativeAdminEnabled()) {
    const created = await initializeNativeAdmin("import", discardCount ? { ...intent, discardCount } : intent);
    return { success: true as const, id: created.revisionId, warnings: validated.warnings };
  }
  const { data, error } = await client.rpc("import_quiz_draft", {
    document: validated.data, import_action: parsedAction.data, origin: parsedSource.data,
    fingerprint: intent.fingerprint,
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

export async function saveImport(raw: string, action: unknown, source: unknown, options: { conversion?: ImportConversion; token?: string | null; simplify?: boolean; recover?: boolean } = {}) {
  const result = await processImport(raw, action, source, options);
  if (result.success && "preview" in result) throw new ImportError(t.unavailable, 503);
  return result;
}
export async function previewImport(raw: string, action: unknown, source: unknown, conversion?: ImportConversion, simplify = false) {
  const result = await processImport(raw, action, source, { preview: true, conversion, simplify });
  if (result.success && !("preview" in result)) throw new ImportError(t.unavailable, 503);
  return result;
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
  // PostgREST caps rows at 1,000; page both stores for complete revision snapshots.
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
  const result = validateRevisionJson(JSON.stringify({ schemaVersion: 1,
    quiz: { slug: quiz.slug, title: quiz.title, ...(quiz.description === null ? {} : { description: quiz.description }), ...(quiz.level === null ? {} : { level: quiz.level }) },
    edition: { number: edition.number, title: revision.title, settings: revision.settings }, filters: revision.filters, questions,
  }), { mode: "draft" });
  if (!result.success) throw new ImportError(t.previewFailed, 503);
  const { data: current, error: currentError } = await client.from("edition_revisions").select("updated_at,status").eq("id", id).single();
  if (currentError || current?.status !== status || current.updated_at !== revision.updated_at) throw new ImportError(t.previewFailed, 409);
  return { ...result, editionId: revision.edition_id as string, audit: { incrementalImports: revision.incremental_imports as Array<{ origin: string; fingerprint: string; count: number; actor: string; at: string }>, createdAt: revision.created_at as string, publishedAt: revision.published_at as string | null, editedBy: revision.edited_by as string | null, sourceRevisionId: revision.source_revision_id as string | null }, version: revision.updated_at, activeRevisionId: edition.active_revision_id as string | null, revisionNumber: revision.number, origin: revision.import_origin, fingerprint: revision.import_fingerprint };
}
