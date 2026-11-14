import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { POST } from "@/app/api/admin/import/route";
import { openIndependentFixture } from "@/tests/fixtures/independent-database";
import { basicQuiz } from "@/tests/fixtures/import-schema";
import { getDraftPreview } from "@/lib/admin/import";
import { newAnonymousSession } from "@/lib/attempts/envelope";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";

let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
let client: SupabaseClient;
beforeAll(async () => {
  const data = basicQuiz(); delete data.quiz.description; delete data.quiz.level;
  fixture = await openIndependentFixture(data);
  client = fixture.client();
});
afterAll(async () => { if (fixture) await fixture.close(); });
function request(raw: string, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/admin/import", { method: "POST", headers: {
    origin: "http://localhost", "content-type": "application/json", "x-import-action": "draft-revision", "x-import-source": "paste", ...headers,
  }, body: raw });
}
async function originalRows() {
  return (await fixture.db.query(`select row_to_json(r) revision,
    (select jsonb_agg(q order by q.position) from revision_questions q where q.revision_id=r.id) questions,
    (select jsonb_agg(k order by k.question_id) from revision_answer_keys k where k.revision_id=r.id) keys,
    (select row_to_json(e) from quiz_editions e where e.id=r.edition_id) edition,
    (select jsonb_agg(a order by a.id) from attempts a) attempts,
    (select jsonb_agg(a order by a.attempt_id,a.question_id) from attempt_answers a) answers
    from edition_revisions r where r.id=$1`, [fixture.revisionId])).rows;
}
it("denies anonymous and learner prompt previews before exposing proposals or keys", async () => {
  const raw = JSON.stringify(fixture.data);
  expect((await POST(request(raw, { "x-import-preview": "true" }))).status).toBe(401);
  for (const status of ["approved", "pending", "rejected", "suspended"]) {
    const learner = await fixture.identity("student", status);
    client = fixture.client();
    await client.auth.signInWithPassword(learner);
    const response = await POST(request(raw, { "x-import-preview": "true", "x-import-prompts": "simplify" }));
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).not.toMatch(/acceptedAnswers|correctOptionId|proposals/);
  }
});
it("binds consent to exact source/action/mode; preserves published keys/history and old signed grading", async () => {
  const admin = await fixture.identity(); client = fixture.client();
  await client.auth.signInWithPassword(admin);
  const original = await originalRows();
  const session = newAnonymousSession();
  const attempt = await startAttempt(fixture.client(), { editionId: fixture.editionId, filters: { family: ["grammar"], category: ["articoli"] } }, session);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  const raw = JSON.stringify(fixture.data, null, 2);
  const previewHeaders = { "x-import-preview": "true" };
  const preservedResponse = await POST(request(raw, previewHeaders));
  expect(preservedResponse.status).toBe(200);
  expect(preservedResponse.headers.get("cache-control")).toBe("private, no-store");
  const preserved = await preservedResponse.json();
  expect(preserved.data).toEqual(fixture.data);
  expect(preserved.proposals).toMatchObject([{ status: "safe" }, { status: "review" }]);
  expect((await POST(request(raw, { "x-import-prompts": "simplify" }))).status).toBe(422);
  expect((await POST(request(raw, { "x-import-prompts": "simplify", "x-import-preview-token": preserved.token }))).status).toBe(422);
  const simplifiedResponse = await POST(request(raw, { ...previewHeaders, "x-import-prompts": "simplify" }));
  expect(simplifiedResponse.status).toBe(200);
  const simplified = await simplifiedResponse.json();
  expect(simplified.data.questions[0]).toEqual({ ...fixture.data.questions[0], prompt: "Vedo Luca e ___ saluto." });
  expect(simplified.data.questions[1]).toEqual(fixture.data.questions[1]);
  const changedHeaders: Record<string, string>[] = [{ "x-import-source": "file" }, { "x-import-action": "new-edition" }, { "x-import-preview-token": "0000000001." + "a".repeat(64) }];
  for (const headers of changedHeaders) {
    expect((await POST(request(raw, { "x-import-prompts": "simplify", "x-import-preview-token": simplified.token, ...headers }))).status).toBe(422);
  }
  expect((await POST(request(raw + " ", { "x-import-prompts": "simplify", "x-import-preview-token": simplified.token }))).status).toBe(422);
  expect((await POST(request(raw, { "x-import-prompts": "unknown" }))).status).toBe(422);
  const invalid = { ...fixture.data, questions: fixture.data.questions.map((q, index) => index === 0 ? { ...q, note: "Non previsto" } : q) };
  expect((await POST(request(JSON.stringify(invalid), { ...previewHeaders, "x-import-prompts": "simplify" }))).status).toBe(422);
  expect(await originalRows()).toEqual(original);
  expect((await fixture.db.query("select count(*)::int n from edition_revisions where edition_id=$1", [fixture.editionId])).rows[0].n).toBe(1);
  const savedResponse = await POST(request(raw, { "x-import-prompts": "simplify", "x-import-preview-token": simplified.token }));
  expect(savedResponse.status).toBe(201);
  const saved = await savedResponse.json();
  expect(JSON.stringify(saved)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  const draft = await getDraftPreview(saved.id);
  expect(draft.data).toEqual(simplified.data);
  expect(draft.fingerprint).toBe(createHash("sha256").update(raw).digest("hex"));
  expect(draft.activeRevisionId).toBe(fixture.revisionId);
  expect(draft.data.questions.map(q => q.id)).toEqual(fixture.data.questions.map(q => q.id));
  expect(await originalRows()).toEqual(original);
  const answers = attempt.questions.map(q => { const source = fixture.data.questions.find(item => item.id === q.id)!;
    return { questionId: q.id, answer: source.type === "multiple-choice" ? source.correctOptionId : source.acceptedAnswers[0] }; });
  expect(await submitAttempt({ envelope: attempt.envelope, answers }, session)).toMatchObject({ correct: 2, total: 2 });
  expect(await originalRows()).toEqual(original);
  expect((await fixture.client().from("revision_answer_keys").select("*").eq("revision_id", saved.id)).error).not.toBeNull();
});
