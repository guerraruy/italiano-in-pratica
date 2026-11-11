import { randomUUID, createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { subtopicQuiz, legacySubtopicQuiz } from "@/tests/fixtures/subtopics";
import { basicQuiz } from "@/tests/fixtures/import-schema";
import { saveImport, previewImport, getDraftPreview, getPublishedRevisionPreview } from "@/lib/admin/import";
import { publishDraft } from "@/lib/admin/publication";
import { createCorrection } from "@/lib/admin/revisions";
import { saveDraft } from "@/lib/admin/editor";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
import { readAttemptInput } from "@/lib/attempts/http";
import { NextRequest } from "next/server";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: ReturnType<typeof fixture.client>;
let adminClient: typeof client;
const slugs: string[] = [];
beforeAll(async () => { fixture = await openAdminAuthFixture(); const admin = await fixture.identity(); client = fixture.client(); await client.auth.signInWithPassword(admin); adminClient = client; });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    const groups = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows.map(r => r.id);
    await fixture.db.query("delete from attempt_answers where attempt_id in(select id from attempts where edition_id=any($1::uuid[]))", [groups]);
    await fixture.db.query("delete from attempts where edition_id=any($1::uuid[])", [groups]);
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select id from edition_revisions where edition_id=any($1::uuid[]))`, [groups]);
    await fixture.db.query("delete from edition_revisions where edition_id=any($1::uuid[])", [groups]);
    await fixture.db.query("delete from quiz_editions where id=any($1::uuid[])", [groups]); await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
    await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
async function setup(input: QuizImportV1, publish = true) {
  const data = structuredClone(input); data.quiz.slug = `subtopic-${randomUUID()}`; slugs.push(data.quiz.slug);
  const raw = JSON.stringify(data); const preview = await previewImport(raw, "new-edition", "paste");
  if (!preview.success) throw Error(JSON.stringify(preview));
  const saved = await saveImport(raw, "new-edition", "paste", { token: preview.token }); if (!saved.success) throw Error(JSON.stringify(saved));
  const d = await getDraftPreview(saved.id);
  if (publish) expect(await publishDraft(saved.id, { version: d.version, activeRevisionId: null })).toEqual({ success: true });
  return { data, revision: saved.id, group: d.editionId };
}
it("authorizes preview independently and never imports or publishes on preview", async () => {
  const data = legacySubtopicQuiz(); data.quiz.slug = `subtopic-${randomUUID()}`; slugs.push(data.quiz.slug);
  const raw = JSON.stringify(data), conversion = { destination: "preposizioni", confirmed: true };
  const before = (await fixture.db.query("select count(*) from quizzes")).rows;
  const preview = await previewImport(raw, "new-edition", "paste", conversion); expect(preview.success).toBe(true); if (!preview.success) return;
  expect(preview.report).toMatchObject({ total: 4, subtopicCount: 2, category: "preposizioni", converted: true });
  expect((await fixture.db.query("select count(*) from quizzes")).rows).toEqual(before);
  await expect(saveImport(raw, "new-edition", "paste", { conversion })).rejects.toMatchObject({ status: 422 });
  await expect(saveImport(raw + " ", "new-edition", "paste", { conversion, token: preview.token })).rejects.toMatchObject({ status: 422 });
  const saved = await saveImport(raw, "new-edition", "paste", { conversion, token: preview.token }); expect(saved.success).toBe(true); if (!saved.success) return;
  const draft = await getDraftPreview(saved.id); expect(draft.data).toEqual(preview.data);
  expect(draft.fingerprint).toBe(createHash("sha256").update(raw).digest("hex"));
  expect((await fixture.db.query("select status from edition_revisions where id=$1", [saved.id])).rows[0].status).toBe("draft");
  expect((await fixture.db.query("select visibility,active_revision_id from quiz_editions where id=$1", [draft.editionId])).rows[0]).toEqual({ visibility: "unpublished", active_revision_id: null });
  expect((await fixture.client().from("revision_questions").select("question_id").eq("revision_id", saved.id)).data).toEqual([]);
});
it.each(["guest", "student", "pending-admin"])("rejects unauthorized %s import and preview", async kind => {
  const denied = fixture.client();
  if (kind !== "guest") { const identity = await fixture.identity(kind === "student" ? "student" : "admin", kind === "student" ? "approved" : "pending"); await denied.auth.signInWithPassword(identity); }
  client = denied;
  try { for (const operation of [saveImport, previewImport]) await expect(operation(JSON.stringify(subtopicQuiz()), "new-edition", "paste")).rejects.toMatchObject({ status: kind === "guest" ? 401 : 403 }); }
  finally { client = adminClient; }
});
it("rejects missing confirmation, malformed/duplicate questions and mismatched destination without writes", async () => {
  const source = await setup(basicQuiz(), false);
  const data = legacySubtopicQuiz(); data.quiz.slug = source.data.quiz.slug;
  expect((await previewImport(JSON.stringify(data), "new-edition", "paste", { destination: "preposizioni", confirmed: false })).success).toBe(false);
  await expect(previewImport(JSON.stringify(data), "new-edition", "paste", { destination: "preposizioni", confirmed: true })).rejects.toMatchObject({ status: 409 });
  data.quiz.slug = `subtopic-${randomUUID()}`; data.questions[1].id = data.questions[0].id;
  expect((await previewImport(JSON.stringify(data), "new-edition", "paste", { destination: "preposizioni", confirmed: true })).success).toBe(false);
});
it("filters the real published union, rejects forgeries/empty values and pins grading/retry through revision changes", async () => {
  const s = await setup(subtopicQuiz(true));
  const session = newAnonymousSession(), guest = fixture.client();
  const filters = { family: ["grammar"], category: ["preposizioni"], subtopic: ["luogo", "tempo"] };
  const a = await startAttempt(guest, { editionId: s.group, filters }, session);
  expect(a.questions).toHaveLength(3); expect(a.questions.every(q => q.metadata?.subtopic === "luogo" || q.metadata?.subtopic === "tempo")).toBe(true);
  expect(verifyAttempt(a.envelope, session)).toMatchObject({ filters, revisionId: s.revision });
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  for (const subtopic of [[], ["forged"], ["luogo", "luogo"]]) await expect(startAttempt(guest, { editionId: s.group, filters: { subtopic } }, session)).rejects.toMatchObject({ status: 400 });
  const general = await startAttempt(guest, { editionId: s.group, filters: { subtopic: ["__unassigned"] } }, session);
  expect(general.questions.map(q => q.id)).toEqual(["sotto-3"]);
  const retry = await startAttempt(guest, { editionId: s.group, filters, previousEnvelope: a.envelope }, session);
  expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.filters).toEqual(a.filters); expect(retry.questions.map(q => q.id)).not.toEqual(a.questions.map(q => q.id));
  await expect(startAttempt(guest, { editionId: s.group, filters: { ...filters, subtopic: ["luogo"] }, previousEnvelope: a.envelope }, session)).rejects.toThrow();
  const correction = await createCorrection(s.revision, {}); const d = await getDraftPreview(correction.id);
  d.data.questions = d.data.questions.map(q => ({ ...q, metadata: { ...q.metadata, subtopic: q.metadata?.subtopic === "tempo" ? "luogo" : "tempo" } }));
  expect((await saveDraft(correction.id, d.version, JSON.stringify(d.data))).success).toBe(true);
  const next = await getDraftPreview(correction.id); expect(await publishDraft(correction.id, { version: next.version, activeRevisionId: s.revision })).toEqual({ success: true });
  const one = await startAttempt(guest, { editionId: s.group, filters: { subtopic: ["luogo"] } }, session);
  expect(one.revisionId).toBe(correction.id); expect(one.questions.map(q => q.id)).toEqual(["sotto-1"]);
  const responses = a.questions.map(q => { const original = s.data.questions.find(item => item.id === q.id)!; return { questionId: q.id, answer: original.type === "multiple-choice" ? original.correctOptionId : original.acceptedAnswers[0] }; });
  const grade = await submitAttempt({ envelope: a.envelope, answers: responses }, session); expect(grade).toMatchObject({ correct: 3, total: 3, percentage: 100 });
  expect((await getPublishedRevisionPreview(s.revision)).data.questions).toEqual(s.data.questions);
  await expect(submitAttempt({ envelope: a.envelope, answers: [{ questionId: "foreign", answer: "x" }] }, session)).rejects.toThrow();
});

it("retries all 1,770 synthetic questions through the unchanged bounded transport", async () => {
  const s = await setup(subtopicQuiz(false, 1770));
  const session = newAnonymousSession(), guest = fixture.client(), filters = { subtopic: ["luogo", "tempo"] };
  const first = await startAttempt(guest, { editionId: s.group, filters }, session);
  const body = JSON.stringify({ editionId: s.group, filters, previousEnvelope: first.envelope });
  expect(Buffer.byteLength(body)).toBeLessThan(65536);
  const parsed = await readAttemptInput(new NextRequest("http://127.0.0.1:3100/api/attempts/start", { method: "POST", headers: { "Content-Type": "application/json" }, body }));
  const retry = await startAttempt(guest, parsed, session);
  expect(retry.questions).toHaveLength(1770); expect(retry.attemptId).not.toBe(first.attemptId);
  expect(new Set(retry.questions.map(q => q.id)).size).toBe(1770);
  expect(verifyAttempt(retry.envelope, session).filters).toEqual(filters);
}, 30000);
