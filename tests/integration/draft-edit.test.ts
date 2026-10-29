import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, conjugationQuiz, pronounQuiz } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { saveImport, getDraftPreview } from "@/lib/admin/import";
import { PUT } from "@/app/api/admin/drafts/[id]/route";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
let id: string;
const slug = `edit-${randomUUID()}`;
const slugs = [slug];
const params = () => ({ params: Promise.resolve({ id }) });
const request = (data: unknown, version: string, origin = "http://localhost") => new NextRequest(`http://localhost/api/admin/drafts/${id}`, { method: "PUT", headers: { origin, "content-type": "application/json", "x-draft-version": version }, body: typeof data === "string" ? data : JSON.stringify(data) });
beforeAll(async () => {
  fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client();
  await client.auth.signInWithPassword(admin);
  const data = basicQuiz(); data.quiz.slug = slug;
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste");
  if (!saved.success) throw new Error("Fixture import failed"); id = saved.id;
});
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("delete from edition_revisions where edited_by=$1 and status='draft'", [admin.id]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
  } finally { await fixture.close(); }
});
it("denies anonymous, learners and every unapproved admin including direct RPC and revoked verification", async () => {
  const original = client;
  client = fixture.client(); expect((await PUT(request("{", "x"), params())).status).toBe(401);
  expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: new Date().toISOString(), document: {} })).error).not.toBeNull();
  for (const [role, status] of [["student", "approved"], ["student", "pending"], ["student", "rejected"], ["student", "suspended"], ["admin", "pending"], ["admin", "rejected"], ["admin", "suspended"]]) {
    const account = await fixture.identity(role, status); client = fixture.client(); await client.auth.signInWithPassword(account);
    expect((await PUT(request("{", "x"), params())).status).toBe(403);
    expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: new Date().toISOString(), document: {} })).error?.code).toBe("42501");
  }
  client = original;
  try {
    await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin.id]);
    expect((await PUT(request("{", "x"), params())).status).toBe(403);
    expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: new Date().toISOString(), document: {} })).error?.code).toBe("42501");
  } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin.id]); }
});
it("saves all supported fields atomically, preserves IDs/provenance and refreshes split preview", async () => {
  const before = await getDraftPreview(id); const data = structuredClone(before.data);
  data.questions[0] = { ...data.questions[0], prompt: "Nuova domanda", options: [{ id: "a", text: "uno" }, { id: "b", text: "un" }, { id: "c", text: "una" }], correctOptionId: "b", explanation: "Nuova spiegazione" } as typeof data.questions[0];
  data.questions[1] = { ...data.questions[1], acceptedAnswers: ["un", "uno"], metadata: { category: "articoli" }, explanation: "Accetta due forme." } as typeof data.questions[1];
  data.questions.push({ ...data.questions[1], id: "added" });
  data.filters = [{ key: "category", label: "Categoria", values: ["articoli"] }];
  const response = await PUT(request(data, before.version), params()); expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const after = await getDraftPreview(id); expect(after.data).toEqual(data); expect(after.version).not.toBe(before.version);
  expect(after.fingerprint).toBe(before.fingerprint); expect(after.origin).toBe(before.origin);
  const guest = fixture.client(); expect((await guest.from("revision_questions").select("*").eq("revision_id", id)).data).toEqual([]);
  expect((await guest.from("revision_answer_keys").select("*").eq("revision_id", id)).error).not.toBeNull();
  data.questions.splice(1, 1);
  expect((await PUT(request(data, after.version), params())).status).toBe(200);
  expect((await getDraftPreview(id)).data).toEqual(data);
});
it("rejects invalid references, blank answers, malformed/oversized input, origin and changed identity without writes", async () => {
  const before = await getDraftPreview(id);
  const invalid = structuredClone(before.data); Object.assign(invalid.questions[0], { correctOptionId: "missing" });
  const response = await PUT(request(invalid, before.version), params()); expect(response.status).toBe(422);
  expect((await response.json()).errors).toContainEqual({ path: "questions[0].correctOptionId", message: "La risposta corretta deve indicare un'opzione esistente." });
  const blank = structuredClone(before.data); Object.assign(blank.questions[1], { acceptedAnswers: [""] });
  expect((await PUT(request(blank, before.version), params())).status).toBe(422);
  expect((await PUT(request("{", before.version), params())).status).toBe(422);
  expect((await PUT(request("a".repeat(2097153), before.version), params())).status).toBe(413);
  expect((await PUT(request(before.data, before.version, "https://evil.example"), params())).status).toBe(403);
  expect((await PUT(request(before.data, "missing"), params())).status).toBe(400);
  const foreign = conjugationQuiz(); foreign.quiz = before.data.quiz; foreign.edition = before.data.edition;
  expect((await PUT(request(foreign, before.version), params())).status).toBe(422);
  expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: before.version, document: foreign })).error?.code).toBe("P0003");
  const identity = structuredClone(before.data); identity.edition.number++;
  expect((await PUT(request(identity, before.version), params())).status).toBe(422);
  expect(await getDraftPreview(id)).toEqual(before);
});
it("rolls back late failures after deleting old content and serializes concurrent saves", async () => {
  const before = await getDraftPreview(id); const invalid = structuredClone(before.data);
  Object.assign(invalid.questions[1], { acceptedAnswers: [] });
  expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: before.version, document: invalid })).error).not.toBeNull();
  expect(await getDraftPreview(id)).toEqual(before);
  const results = await Promise.all([PUT(request(before.data, before.version), params()), PUT(request(before.data, before.version), params())]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await PUT(request(before.data, before.version), params())).status).toBe(409);
});
it("refuses published snapshots without changing their rows, keys, active pointers or pinned attempts", async () => {
  const snapshot = async () => (await fixture.db.query("select (select jsonb_agg(to_jsonb(e)) from quiz_editions e where active_revision_id is not null) editions,(select jsonb_agg(to_jsonb(r)) from edition_revisions r where status='published') revisions,(select jsonb_agg(to_jsonb(q)) from revision_questions q join edition_revisions r on r.id=q.revision_id where r.status='published') questions,(select jsonb_agg(to_jsonb(k)) from revision_answer_keys k join edition_revisions r on r.id=k.revision_id where r.status='published') keys,(select jsonb_agg(to_jsonb(a)) from attempts a) attempts")).rows;
  const before = await snapshot();
  const published = (await fixture.db.query("select id,updated_at::text from edition_revisions where status='published' limit 1")).rows[0];
  const oldId = id; id = published.id;
  try {
    expect((await PUT(request(basicQuiz(), new Date(published.updated_at).toISOString()), params())).status).toBe(409);
    expect((await client.rpc("save_quiz_draft", { revision_id: id, expected_version: published.updated_at, document: basicQuiz() })).error?.code).toBe("P0002");
  } finally { id = oldId; }
  expect(await snapshot()).toEqual(before);
});

it("retains incomplete coverage warnings when editing conjugation and pronoun metadata/filters", async () => {
  const oldId = id;
  try {
    for (const data of [conjugationQuiz(), pronounQuiz()]) {
      data.quiz.slug = `edit-${randomUUID()}`; slugs.push(data.quiz.slug);
      const imported = await saveImport(JSON.stringify(data), "new-edition", "paste");
      if (!imported.success) throw new Error("Fixture import failed"); id = imported.id;
      const before = await getDraftPreview(id); const changed = structuredClone(before.data);
      changed.filters = [];
      const metadata = changed.questions[0].metadata!;
      if (metadata.verb) { metadata.verb = "restare"; metadata.tense = "futuro"; metadata.person = "noi"; }
      else { metadata.category = "indirect-stressed"; metadata.pronounVariant = "loro-feminine"; }
      const response = await PUT(request(changed, before.version), params()); expect(response.status).toBe(200);
      expect((await response.json()).warnings.length).toBeGreaterThan(0);
      const after = await getDraftPreview(id); expect(after.data).toEqual(changed); expect(after.warnings.length).toBeGreaterThan(0);
    }
  } finally { id = oldId; }
});
