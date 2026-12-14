import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { ImportError } from "./import";
import { quizSchemaV1, questionSchemaV1 } from "@/lib/validation/import-schema";
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";
import { nativeAdminRpc, nativeAdminAvailable, nativeAdminEnabled, initializeNativeAdmin, progressSchema, mutationResultSchema, boundedAdminResponse } from "./scalable-transport";
import { certifyNativePage, certificationStatus } from "./scalable-publication";
import { inspectNativeAllocation } from "./scalable-lifecycle";
import type { ScalableContext } from "./scalable-import-model";

const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const issue = z.object({ path: z.string(), message: z.string() });
export const contextSchema = z.object({
  revisionId: z.uuid(), groupId: z.uuid(), activeRevisionId: z.uuid().nullable(), backend: z.enum(["legacy", "versions"]),
  generation: integer.nullable(), title: z.string(), status: z.enum(["draft", "published"]), settings: quizSchemaV1.shape.edition.shape.settings,
  number: integer, quiz: quizSchemaV1.shape.quiz, copyState: z.enum(["copying", "complete"]).nullable(),
  step: integer.nullable(), processed: integer.nullable(), total: integer.nullable(), operationId: z.uuid().nullable(), questionCount: integer.nullable(),
});
const base = { revisionId: z.uuid(), generation: integer };
const overviewSchema = z.object({
  generation: integer.nullable(), activeRevisionId: z.uuid().nullable(), status: z.enum(["draft", "published"]),
  groupName: z.string(), category: z.string().nullable(), visibility: z.enum(["published", "unpublished", "archived"]),
  revisionNumber: integer, draftCount: integer.nullable(),
  publication: z.object({ number: integer, title: z.string(), count: integer }).nullable(),
  lastBatch: z.object({ inserted: integer, generation: integer }).nullable(),
  changes: z.object({ added: integer, retained: integer, modified: integer, removed: integer }).nullable(),
  certification: z.enum(["none", "own", "other"]),
  validationState: z.enum(["running", "complete", "failed"]).nullable(),
});
const pageQuery = z.object({ ...base, cursor: z.string().max(32768).nullable().optional(), search: z.string().max(120).default(""),
  field: z.enum(["id", "prompt"]).default("id"), filters: z.partialRecord(z.enum(["category", "verb", "tense", "person", "polarity", "pronounVariant", "subtopic"]), z.string()).default({}) }).strict();
const mutation = z.object({ ...base, groupId: z.uuid(), activeRevisionId: z.uuid().nullable(), operationId: z.uuid(), origin: z.enum(["file", "paste"]), raw: z.string() }).strict();
type Client = Awaited<ReturnType<typeof requireAdmin>>["client"];
const hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
function secret() {
  const key = process.env.ATTEMPT_SIGNING_SECRET;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) throw new ImportError(t.failed, 503);
  return Buffer.from(key, "hex");
}
export function sealAdminValue(purpose: string, value: unknown, expires = Math.floor(Date.now() / 1000) + 600) {
  const payload = Buffer.from(JSON.stringify({ value, expires })).toString("base64url");
  const signature = createHmac("sha256", secret()).update(`iip-scalable-${purpose}-v1\0${payload}`).digest("hex");
  return `${payload}.${signature}`;
}
function readAdminValue(purpose: string, token: string): { value: unknown; expires: number } {
  if (token.length > 32768 || !/^[\w-]+\.[a-f0-9]{64}$/.test(token)) throw new ImportError(t.conflict, 409);
  const [payload, signature] = token.split(".");
  const expected = createHmac("sha256", secret()).update(`iip-scalable-${purpose}-v1\0${payload}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) throw new ImportError(t.conflict, 409);
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!Number.isSafeInteger(parsed.expires)) throw new Error();
    return parsed;
  } catch { throw new ImportError(t.conflict, 409); }
}
export function openAdminValue(purpose: string, token: string, allowExpired = false): unknown {
  const { value, expires } = readAdminValue(purpose, token);
  if (!allowExpired && expires <= Date.now() / 1000) throw new ImportError(t.conflict, 409);
  return value;
}
async function rpc(client: Client, name: string, input: unknown) {
  const { data, error } = await client.rpc(name, { input });
  if (error) {
    if (error.code === "42501") throw new ImportError("Non hai i permessi per questa operazione.", 403);
    if (["40001", "23505", "40P01", "55P03"].includes(error.code)) throw new ImportError(t.conflict, 409);
    if (["23514", "22023"].includes(error.code)) throw new ImportError(t.invalid, 422, "questions");
    if (error.code === "54000") throw new ImportError(t.large, 413);
    if (error.code === "55000") throw new ImportError(t.inactive, 409);
    throw new ImportError(t.failed, 503);
  }
  return data;
}
export async function getScalableContext(id: string, includeOverview = false): Promise<ScalableContext | null> {
  const { client } = await requireAdmin();
  if (!z.uuid().safeParse(id).success) throw new ImportError(t.invalid);
  const { data, error } = await client.rpc("qs_admin_context", { target: id });
  if (error?.code === "PGRST202") return null; // Pre-installation legacy administration.
  if (error) throw new ImportError(t.failed, 503);
  const result = contextSchema.safeParse(data);
  if (!result.success) throw new ImportError(t.failed, 503);
  if (result.data.backend !== "versions" && !nativeAdminEnabled()) return null;
  let overview;
  if (includeOverview) {
    const { data, error } = await client.rpc("qs_admin_metadata", { input: { kind: "import-overview", revisionId: id } });
    if (error && !["PGRST202", "22023"].includes(error.code)) throw new ImportError(t.failed, 503);
    if (!error) {
      const { generation, activeRevisionId, status, ...facts } = overviewSchema.parse(data);
      if (generation !== result.data.generation || activeRevisionId !== result.data.activeRevisionId || status !== result.data.status
        || (facts.draftCount !== null && facts.draftCount !== result.data.questionCount)) throw new ImportError(t.conflict, 409);
      overview = facts;
    }
  }
  return { ...result.data, copyState: result.data.backend === "legacy" && result.data.status === "published" ? "complete" as const : result.data.copyState,
    transportEnabled: await nativeAdminAvailable(), overview };
}
async function readAdminQuestionPage(input: unknown) {
  const { client, user } = await requireAdmin();
  const parsed = pageQuery.safeParse(input); if (!parsed.success) throw new ImportError(t.invalid);
  const { cursor, ...query } = parsed.data;
  let after: number | null = null;
  if (cursor) {
    const decoded = z.object({ actor: z.uuid(), query: z.unknown(), after: integer }).safeParse(openAdminValue("page", cursor));
    if (!decoded.success || decoded.data.actor !== user.id || JSON.stringify(decoded.data.query) !== JSON.stringify(query)) throw new ImportError(t.conflict, 409);
    after = decoded.data.after;
  }
  const result = z.object({ items: z.array(z.object({ position: integer, version: z.uuid(), question: questionSchemaV1 })).max(100), after: integer.nullable(), generation: integer }).safeParse(await rpc(client, "qs_preview_page", { ...query, after }));
  if (!result.success) throw new ImportError(t.failed, 503);
  return { client, user, query, after, page: result.data };
}
export async function scalableQuestionPage(input: unknown) {
  const { user, query, page } = await readAdminQuestionPage(input);
  // Reserve space for item proofs and the signed next-page cursor. If a SQL
  // page needs fewer rows at HTTP level, continue from the last returned position.
  const selected: typeof page.items = [];
  for (const item of page.items) {
    if (selected.length && Buffer.byteLength(JSON.stringify([...selected, item]), "utf8") > 440000) break;
    selected.push(item);
  }
  if (selected.length < page.items.length) page.after = selected.at(-1)!.position;
  page.items = selected;
  return { items: page.items, generation: page.generation, cursor: page.after === null ? null : sealAdminValue("page", { actor: user.id, query, after: page.after }) };
}
export async function scalableImport(input: unknown, confirmToken?: string, proofOnly = false, renew = false) {
  const { client, user } = await requireAdmin();
  const parsed = mutation.safeParse(input); if (!parsed.success) throw new ImportError(t.invalid);
  const { raw, ...intent } = parsed.data;
  const validated = validateIncrementalBatch(raw);
  if (!validated.success) return validated;
  const request = { ...intent, action: "append", rawSha256: hash(raw), questions: validated.data.questions, filters: validated.data.filters };
  const binding = { actor: user.id, requestHash: hash(JSON.stringify(request)) };
  if (confirmToken !== undefined) {
    const { value, expires } = readAdminValue("preview", confirmToken);
    if (JSON.stringify(value) !== JSON.stringify(binding)) throw new ImportError(t.conflict, 409);
    const replay = await rpc(client, "qs_batch_receipt", request);
    if (replay) return { success: true, ...replay };
    if (!renew) {
      if (expires <= Date.now() / 1000) throw new ImportError(t.conflict, 409, "$", "preview-expired");
      // The old wrapper remains closed; only the reviewed service bridge writes.
      return { success: true, ...await nativeAdminRpc("append", request, mutationResultSchema) };
    }
  }
  // Process bounded existence/warning pages server-side; never load existing content.
  const errors: z.infer<typeof issue>[] = [], warnings: z.infer<typeof issue>[] = [];
  let warningAfter: number | null = null;
  for (let offset = 0; offset < request.questions.length && errors.length < 100; offset += 100) {
    const report = z.object({ errors: z.array(issue).max(100), warnings: z.array(issue).max(100) }).parse(await rpc(client, "qs_check_batch", {
      revisionId: intent.revisionId, generation: intent.generation, questions: request.questions.slice(offset, offset + 100), offset,
    }));
    errors.push(...report.errors);
    for (const warning of report.warnings) {
      if (validated.warnings.length + warnings.length < 100) warnings.push(warning);
      else if (warningAfter === null) warningAfter = Number(/^questions\[(\d+)\]/.exec(warning.path)?.[1] ?? offset);
    }
  }
  if (errors.length) return { success: false, errors: errors.slice(0, 100), warnings: [] };
  const items = proofOnly ? [] : incomingPage(request.questions, 0).items;
  return { success: true, token: sealAdminValue("preview", binding), incoming: request.questions.length,
    warnings: [...validated.warnings, ...warnings].slice(0, 100), moreWarnings: warningAfter !== null, warningAfter,
    items, previewCount: items.length };
}
export async function scalableEdit(input: unknown) {
  const { client, user } = await requireAdmin();
  const parsed = z.object({ ...base, groupId: z.uuid(), activeRevisionId: z.uuid().nullable(), operationId: z.uuid(), token: z.string().max(32768), question: questionSchemaV1.optional(), remove: z.boolean().optional() }).strict().safeParse(input);
  if (!parsed.success) throw new ImportError(t.invalid);
  const { token, question, remove, ...intent } = parsed.data;
  const proof = z.object({ actor: z.uuid(), revisionId: z.uuid(), generation: integer, id: z.string(), version: z.uuid() }).parse(openAdminValue("item", token, true));
  if (proof.actor !== user.id || proof.revisionId !== intent.revisionId || proof.generation !== intent.generation ||
    (question && question.id !== proof.id) || !!question === !!remove) throw new ImportError(t.conflict, 409);
  const request = { ...intent, origin: "editor", action: "edit", rawSha256: hash(JSON.stringify({ question, remove })), questions: [{ id: proof.id, expectedVersion: proof.version, ...(question ? { question } : { remove: true }) }] };
  const replay = await rpc(client, "qs_batch_receipt", request);
  if (replay) return replay;
  openAdminValue("item", token);
  return nativeAdminRpc("edit", request, mutationResultSchema);
}
export async function scalableAdminOperation(operation: string, input: unknown) {
  const { client, user } = await requireAdmin();
  if (operation === "page") {
    const page = await scalableQuestionPage(input);
    return { ...page, items: page.items.map(item => ({ ...item, token: sealAdminValue("item", { actor: user.id, revisionId: (input as { revisionId: string }).revisionId, generation: page.generation, id: item.question.id, version: item.version }) })) };
  }
  if (operation === "preview") return scalableImport(input);
  if (operation === "append-proof") return scalableImport(input, undefined, true);
  if (operation === "incoming" || operation === "warnings") {
    const value = z.object({ intent: mutation, token: z.string().max(32768), after: integer }).strict().parse(input);
    const { raw, ...intent } = value.intent;
    const validated = validateIncrementalBatch(raw); if (!validated.success) return validated;
    const request = { ...intent, action: "append", rawSha256: hash(raw), questions: validated.data.questions, filters: validated.data.filters };
    if (JSON.stringify(openAdminValue("preview", value.token)) !== JSON.stringify({ actor: user.id, requestHash: hash(JSON.stringify(request)) })) throw new ImportError(t.conflict, 409);
    if (operation === "warnings") {
      const result = await rpc(client, "qs_check_batch", { revisionId: intent.revisionId, generation: intent.generation, questions: request.questions.slice(value.after, value.after + 100), offset: value.after });
      return { ...result, after: value.after + 100 < request.questions.length ? value.after + 100 : null };
    }
    return incomingPage(request.questions, value.after);
  }
  if (operation === "export") {
    // Use the authoritative SQL page, not the shorter proof-bearing UI page.
    // Both reads check the pinned generation; verify their exact sequence too.
    const { client, user, query, after, page } = await readAdminQuestionPage(input);
    const part = z.strictObject({ document: z.unknown(), after: integer.nullable(), generation: integer, revisionId: z.uuid() })
      .parse(await rpc(client, "qs_export_part", { ...query, after }));
    const checked = validateIncrementalBatch(JSON.stringify(part.document));
    if (!checked.success) throw new ImportError(t.failed, 503);
    if (part.revisionId !== query.revisionId || part.generation !== query.generation || page.generation !== query.generation ||
      part.after !== page.after || JSON.stringify(checked.data.questions) !== JSON.stringify(page.items.map(item => item.question))) {
      throw new ImportError(t.conflict, 409);
    }
    return { document: checked.data, manifest: { format: "iip-question-parts-v1", revisionId: part.revisionId, generation: part.generation,
      query, nextCursor: part.after === null ? null : sealAdminValue("page", { actor: user.id, query, after: part.after }), questionCount: checked.data.questions.length,
      firstPosition: page.items[0]?.position, lastPosition: page.items.at(-1)?.position,
      sha256: hash(JSON.stringify(checked.data) + "\n"),
      declarations: { operation: "metadata", input: { revisionId: query.revisionId, generation: query.generation, kind: "definitions" } },
      publicationCertified: false } };
  }
  if (operation === "confirm") {
    const value = z.object({ intent: z.unknown(), token: z.string().max(32768), renew: z.literal(true).optional() }).strict().parse(input);
    return scalableImport(value.intent, value.token, value.renew, value.renew);
  }
  if (operation === "edit") return scalableEdit(input);
  if (operation === "settings") {
    const intent = z.strictObject({ ...base, groupId: z.uuid(), activeRevisionId: z.uuid().nullable(), operationId: z.uuid(), title: z.string().trim().min(1).max(200), settings: quizSchemaV1.shape.edition.shape.settings, filters: quizSchemaV1.shape.filters.refine(values => values.reduce((count, value) => count + 1 + value.values.length, 0) <= 100).optional() }).parse(input);
    const request = { ...intent, action: "edit", origin: "editor", questions: [], rawSha256: hash(JSON.stringify(intent)) };
    const replay = await rpc(client, "qs_batch_receipt", request);
    return replay ?? nativeAdminRpc("edit", request, mutationResultSchema);
  }
  if (operation === "adopt") {
    const intent = z.strictObject({ revisionId: z.uuid(), generation: integer, activeRevisionId: z.uuid().nullable(), operationId: z.uuid() }).parse(input);
    await initializeNativeAdmin("adopt", intent);
    return getScalableContext(intent.revisionId, true);
  }
  if (operation === "context") return getScalableContext(z.object({ revisionId: z.uuid() }).strict().parse(input).revisionId, true);
  if (operation === "metadata") {
    const { cursor, ...query } = z.object({ ...base, kind: z.enum(["definitions", "values", "coverage", "history"]), key: z.string().max(32).optional(), cursor: z.string().max(32768).nullable().optional() }).strict().parse(input);
    let after: number | null = null, afterKey: string | null = null;
    if (cursor) {
      const decoded = z.object({ actor: z.uuid(), query: z.unknown(), after: integer.nullable(), afterKey: z.string().nullable() }).parse(openAdminValue("metadata", cursor));
      if (decoded.actor !== user.id || JSON.stringify(decoded.query) !== JSON.stringify(query)) throw new ImportError(t.conflict, 409);
      after = decoded.after; afterKey = decoded.afterKey;
    }
    const result = z.object({ items: z.array(z.unknown()).max(100), after: integer.nullable(), afterKey: z.string().nullable(), generation: integer }).parse(await rpc(client, "qs_admin_metadata", { ...query, after, afterKey }));
    return { items: result.items, generation: result.generation, cursor: result.after !== null || result.afterKey !== null
      ? sealAdminValue("metadata", { actor: user.id, query, after: result.after, afterKey: result.afterKey }) : null };
  }
  if (operation === "certify") return certifyNativePage(input);
  if (operation === "certification-status") return certificationStatus(input);
  if (operation === "allocation-status") return inspectNativeAllocation(input);
  const schemas = {
    begin: z.object({ groupId: z.uuid(), sourceId: z.uuid().nullable(), activeRevisionId: z.uuid().nullable(), operationId: z.uuid(), title: z.string().trim().min(1).max(200).optional(), settings: quizSchemaV1.shape.edition.shape.settings.optional() }).strict(),
    recover: z.object({ groupId: z.uuid(), sourceId: z.uuid(), activeRevisionId: z.uuid().nullable(), operationId: z.uuid() }).strict(),
    copy: z.object({ revisionId: z.uuid(), step: integer, limit: z.number().int().min(1).max(1000).optional() }).strict(),
    status: z.object({ groupId: z.uuid(), operationId: z.uuid() }).strict(),
  };
  if (!Object.hasOwn(schemas, operation)) throw new ImportError(t.invalid);
  const key = operation as keyof typeof schemas;
  const parsed = schemas[key].safeParse(input); if (!parsed.success) throw new ImportError(t.invalid);
  if (key === "status") return rpc(client, "qs_import_status", parsed.data);
  return nativeAdminRpc(key, parsed.data, progressSchema);
}

function incomingPage(items: z.infer<typeof questionSchemaV1>[], after: number) {
  if (after >= items.length) throw new ImportError(t.conflict, 409);
  const selected: typeof items = [];
  for (const item of items.slice(after, after + 20)) {
    if (selected.length && Buffer.byteLength(JSON.stringify([...selected, item]), "utf8") > 440000) break;
    selected.push(item);
  }
  const result = { items: selected, after: after + selected.length < items.length ? after + selected.length : null };
  boundedAdminResponse(result, selected.length === 1 ? 2097152 : 524288);
  return result;
}
