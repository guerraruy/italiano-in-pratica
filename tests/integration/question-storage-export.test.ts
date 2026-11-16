import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const binding = vi.hoisted(() => ({ client: undefined as SupabaseClient | undefined }));
// Bind the framework cookie client to a real signed-in Auth session. Authorization,
// origin/quota/body handling, export adapter and PostgREST/SQL are not mocked.
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => {
  if (!binding.client) throw Error("Synthetic request session required"); return binding.client;
} }));
import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { POST } from "@/app/api/admin/scalable/route";
import { openAdminValue } from "@/lib/admin/scalable-imports";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";

let f: Awaited<ReturnType<typeof openTransportFixture>>;
let admin: SupabaseClient;
let target: { revisionId: string; generation: number };
let expected: Array<{ position: number; question: Record<string, unknown> }>;
const origin = "http://127.0.0.1:3100";
const request = (operation: string, input: object) => POST(new NextRequest(`${origin}/api/admin/scalable`, {
 method: "POST", headers: { origin, host: "127.0.0.1:3100", "content-type": "application/json", "x-admin-operation": operation }, body: JSON.stringify(input),
}));
async function read(operation: string, input: object) {
 const response = await request(operation, input);
 expect(response.status, operation).toBe(200);
 expect(response.headers.get("cache-control")).toBe("private, no-store");
 return response.json();
}
beforeAll(async () => {
 f = await openTransportFixture(); await f.gate(true);
 const draft = await f.draft();
 const questions = Array.from({ length: 110 }, (_, i) => ({
  id: `export-${String(i).padStart(3, "0")}`, prompt: `Testo sintetico ${i}: ${"x".repeat(3600)}${"è".repeat(500)}`,
  metadata: { category: "articoli", subtopic: "campione" }, explanation: "Spiegazione sintetica, con accenti e apostrofi: è l’amica.",
  ...(i % 2 ? { type: "text-input", acceptedAnswers: ["è l’amica", "è l’amico"] }
    : { type: "multiple-choice", options: [{ id: "a", text: "l’amica" }, { id: "b", text: "l’amico" }], correctOptionId: "a" }),
 }));
 const appended = await f.invoke("append", { groupId: draft.groupId, revisionId: draft.revisionId, generation: draft.generation, activeRevisionId: null,
  operationId: randomUUID(), action: "append", origin: "paste", rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"), questions, filters: [] });
 const removals = (await f.db.query("select question_id,version_id from private.revision_question_memberships where revision_id=$1 and position in (1,75) order by position", [draft.revisionId])).rows;
 const edited = await f.invoke("edit", { groupId: draft.groupId, revisionId: draft.revisionId, generation: appended.generation, activeRevisionId: null,
  operationId: randomUUID(), action: "edit", origin: "editor", rawSha256: "a".repeat(64), questions: removals.map(q => ({ id: q.question_id, expectedVersion: q.version_id, remove: true })) });
 target = { revisionId: draft.revisionId, generation: edited.generation };
 expected = (await f.db.query("select position::int,private.qs_question_document(version_id) question from private.revision_question_memberships where revision_id=$1 order by position", [target.revisionId])).rows;
 admin = f.client(); expect((await admin.auth.signInWithPassword(f.actor)).error).toBeNull(); binding.client = admin;
 // Protected exports remain read-only; no native write gate is needed to read.
 await f.gate(false);
});
afterAll(async () => { await f?.close(); });

it("exports an ordinary page with matching content, range, count, digest and terminal cursor", async () => {
 const query = { ...target, search: "export-10" };
 const preview = await read("page", query), part = await read("export", query);
 expect(preview.items).toHaveLength(10);
 expect(part.manifest).toMatchObject({ questionCount: 10, firstPosition: 100, lastPosition: 109, nextCursor: null, publicationCertified: false });
 expect(isDeepStrictEqual(part.document.questions, preview.items.map((i: { question: unknown }) => i.question))).toBe(true);
 expect(part.manifest.sha256 === createHash("sha256").update(JSON.stringify(part.document) + "\n").digest("hex")).toBe(true);
});
it("separates shortened preview from complete export across the byte boundary without missing or repeated questions", async () => {
 const preview = await read("page", target), first = await read("export", target);
 expect(Buffer.byteLength(JSON.stringify(preview), "utf8")).toBeLessThanOrEqual(524288);
 expect(first.document.questions.length).toBeGreaterThan(preview.items.length);
 expect(Buffer.byteLength(JSON.stringify(first.document.questions), "utf8")).toBeGreaterThan(440000);
 const previewProof = openAdminValue("page", preview.cursor) as { after: number };
 expect(previewProof.after).toBe(preview.items.at(-1).position);
 const ids: string[] = [];
 let cursor: string | null = null, after = -1, parts = 0;
 for (; parts < 4; parts++) {
  const part: { document: QuizImportV1; manifest: { questionCount: number; firstPosition: number; lastPosition: number; nextCursor: string | null; sha256: string } } = parts === 0 ? first : await read("export", { ...target, cursor });
  const questions = part.document.questions as Array<{ id: string }>;
  const actualRows = expected.filter(row => row.position > after).slice(0, questions.length);
  expect(isDeepStrictEqual(questions, actualRows.map(row => row.question))).toBe(true);
  expect(part.manifest.questionCount).toBe(questions.length);
  expect(part.manifest.firstPosition).toBe(actualRows[0].position);
  expect(part.manifest.lastPosition).toBe(actualRows.at(-1)!.position);
  expect(part.manifest.sha256 === createHash("sha256").update(JSON.stringify(part.document) + "\n").digest("hex")).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(part), "utf8")).toBeLessThanOrEqual(2097152);
  ids.push(...questions.map(q => q.id)); after = part.manifest.lastPosition; cursor = part.manifest.nextCursor;
  if (cursor === null) { parts++; break; }
  const proof = openAdminValue("page", cursor) as { after: number; query: { revisionId: string; generation: number } };
  expect(proof.after).toBe(after); expect(proof.query).toMatchObject(target);
 }
 expect(parts).toBeGreaterThan(1); expect(parts).toBeLessThan(4); expect(cursor).toBeNull();
 expect(ids).toEqual(expected.map(row => row.question.id)); expect(new Set(ids).size).toBe(108);
});
it("rejects altered, query-mismatched, stale and other-actor cursors", async () => {
 const first = await read("export", target), cursor = first.manifest.nextCursor;
 expect((await request("export", { ...target, cursor: cursor.slice(0, -1) + (cursor.endsWith("0") ? "1" : "0") })).status).toBe(409);
 expect((await request("export", { ...target, cursor, search: "export-10" })).status).toBe(409);
 expect((await request("export", { ...target, cursor, generation: target.generation + 1 })).status).toBe(409);
 const other = await f.identity(); const client = f.client(); expect((await client.auth.signInWithPassword(other)).error).toBeNull(); binding.client = client;
 try { expect((await request("export", { ...target, cursor })).status).toBe(409); } finally { binding.client = admin; }
});
it("keeps answers private from guests, learners and a revoked admin", async () => {
 binding.client = f.client();
 try {
  const guest = await request("export", target); expect(guest.status).toBe(401); expect((await guest.text()).includes("acceptedAnswers")).toBe(false);
  const learner = await f.identity("student", "approved"); const student = f.client(); expect((await student.auth.signInWithPassword(learner)).error).toBeNull(); binding.client = student;
  const denied = await request("export", target); expect(denied.status).toBe(403); expect((await denied.text()).includes("correctOptionId")).toBe(false);
  binding.client = admin;
  await f.db.query("update public.profiles set approval_status='suspended' where id=$1", [f.actor.id]);
  expect((await request("export", target)).status).toBe(403);
 } finally { await f.db.query("update public.profiles set approval_status='approved' where id=$1", [f.actor.id]); binding.client = admin; }
});
it("returns explicit 413 without a partial export when the final serialized envelope cannot fit", async () => {
 await f.gate(true);
 const draft = await f.draft();
 const question = { id: "unrepresentable", type: "text-input", prompt: "Testo sintetico: " + "x".repeat(1997152), metadata: { category: "articoli" }, acceptedAnswers: ["risposta sintetica"] };
 await f.invoke("append", { groupId: draft.groupId, revisionId: draft.revisionId, generation: draft.generation, activeRevisionId: null,
  operationId: randomUUID(), action: "append", origin: "paste", rawSha256: "b".repeat(64), questions: [question], filters: [] });
 const titleBytes = 2097152 - 300 - Buffer.byteLength(JSON.stringify({ schemaVersion: 1, quiz: { slug: `transport-${draft.family}`, title: "" }, edition: { number: 1, title: "Bozza di prova", settings: { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" } }, filters: [], questions: [question] }), "utf8");
 await f.db.query("update public.quizzes set title=$2 where id=$1", [draft.family, "T".repeat(titleBytes)]);
 const generation = Number((await f.db.query("select generation from private.revision_storage where revision_id=$1", [draft.revisionId])).rows[0].generation);
 await f.gate(false);
 // Verify SQL can represent this part: failure must be the unchanged final HTTP cap.
 const sql = await admin.rpc("qs_export_part", { input: { revisionId: draft.revisionId, generation } }); expect(sql.error).toBeNull();
 expect(Buffer.byteLength(JSON.stringify(sql.data.document), "utf8")).toBeLessThan(2097152);
 const response = await request("export", { revisionId: draft.revisionId, generation }); expect(response.status).toBe(413);
 const body = await response.json(); expect(body.success).toBe(false); expect(body).not.toHaveProperty("document"); expect(body).not.toHaveProperty("manifest");
});
