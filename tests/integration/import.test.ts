import { randomUUID, createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, conjugationQuiz } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { POST } from "@/app/api/admin/import/route";
import { GET } from "@/app/api/admin/drafts/[id]/route";
import { validateQuizJson } from "@/lib/validation/import-schema";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
const payload = () => { const data = basicQuiz(); data.quiz.slug = `import-${randomUUID()}`; slugs.push(data.quiz.slug); return data; };
const request = (raw: string, action = "new-edition", source = "paste", origin = "http://localhost") => new NextRequest("http://localhost/api/admin/import", {
  method: "POST", headers: { origin, "content-type": "application/json", "x-import-action": action, "x-import-source": source }, body: raw,
});
const preview = (id: string) => GET(new Request("http://localhost"), { params: Promise.resolve({ id }) });
const counts = async () => (await fixture.db.query("select (select count(*) from quizzes) q,(select count(*) from quiz_editions) e,(select count(*) from edition_revisions) r,(select count(*) from revision_questions) i,(select count(*) from revision_answer_keys) k")).rows[0];
beforeAll(async () => { fixture = await openAdminAuthFixture(); client = fixture.client(); admin = await fixture.identity(); });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("delete from edition_revisions where edited_by=$1 and status='draft'", [admin.id]);
    await fixture.db.query("delete from quiz_editions where quiz_id in (select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
  } finally { await fixture.close(); }
});

describe("import transaction, protected preview and RLS", () => {
  it("denies anonymous import/preview before parsing or revealing content", async () => {
    expect((await POST(request("{"))).status).toBe(401);
    expect((await preview("40000000-0000-4000-8000-000000000003")).status).toBe(401);
    expect((await client.rpc("import_quiz_draft", { document: payload(), import_action: "new-edition", origin: "paste", fingerprint: "a".repeat(64) })).error).not.toBeNull();
  });
  it.each([["student", "approved"], ["student", "pending"], ["student", "rejected"], ["student", "suspended"], ["admin", "pending"], ["admin", "rejected"], ["admin", "suspended"]])("denies %s/%s with forged role metadata, including direct RPC", async (role, status) => {
    const user = await fixture.identity(role, status);
    client = fixture.client();
    expect((await client.auth.signInWithPassword({ email: user.email, password: user.password })).error).toBeNull();
    expect((await POST(request(JSON.stringify(payload())))).status).toBe(403);
    expect((await preview(randomUUID())).status).toBe(403);
    expect((await client.rpc("import_quiz_draft", { document: payload(), import_action: "new-edition", origin: "paste", fingerprint: "a".repeat(64) })).error).not.toBeNull();
  });
  it("allows only verified provisioned admin and persists split data/provenance atomically", async () => {
    client = fixture.client();
    await client.auth.signInWithPassword({ email: admin.email, password: admin.password });
    const data = payload();
    data.questions[0].prompt = '<script>window.importExecuted=true</script>';
    const raw = JSON.stringify(data, null, 2);
    const response = await POST(request(raw));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(Object.keys(result).sort()).toEqual(["id", "success", "warnings"]);
    const revision = (await fixture.db.query("select * from edition_revisions where id=$1", [result.id])).rows[0];
    expect(revision).toMatchObject({ status: "draft", number: 1, import_origin: "paste", edited_by: admin.id, import_fingerprint: createHash("sha256").update(raw).digest("hex") });
    const stored = (await fixture.db.query("select * from revision_questions where revision_id=$1 order by position", [result.id])).rows;
    expect(stored).toHaveLength(2);
    expect(JSON.stringify(stored)).not.toMatch(/accepted_answers|correct_option_id|explanation/);
    const responsePreview = await preview(result.id);
    expect(responsePreview.headers.get("cache-control")).toBe("private, no-store");
    expect((await responsePreview.json()).data).toEqual(data);
    expect((await fixture.db.query("select visibility,active_revision_id from quiz_editions where id=$1", [revision.edition_id])).rows[0]).toEqual({ visibility: "unpublished", active_revision_id: null });
    const guest = fixture.client();
    expect((await guest.from("quizzes").select("id").eq("slug", data.quiz.slug)).data).toEqual([]);
    expect((await guest.from("revision_questions").select("prompt").eq("revision_id", result.id)).data).toEqual([]);
    expect((await guest.from("revision_answer_keys").select("*").eq("revision_id", result.id)).error).not.toBeNull();
    const before = await counts();
    const collision = await POST(request(raw));
    expect(collision.status).toBe(409);
    expect((await collision.json()).errors[0].path).toBe("edition.number");
    expect(await counts()).toEqual(before);
    // Explicit revision adds a draft without replacing any prior snapshot.
    expect((await POST(request(raw, "draft-revision", "file"))).status).toBe(201);
    expect((await preview(result.id)).status).toBe(200);
    // Live verification revocation is enforced even for a valid existing JWT.
    try {
      await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin.id]);
      expect((await preview(result.id)).status).toBe(403);
      expect((await POST(request(raw, "draft-revision"))).status).toBe(403);
    } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin.id]); }
  });
  it("rejects malformed/unsupported/invalid/oversized input and precise paths without writes", async () => {
    const before = await counts();
    const invalid = payload();
    invalid.questions[0] = { ...invalid.questions[0], correctOptionId: "missing" } as typeof invalid.questions[0];
    const bad = await POST(request(JSON.stringify(invalid)));
    expect(bad.status).toBe(422);
    expect((await bad.json()).errors[0].path).toBe("questions[0].correctOptionId");
    expect((await POST(request("{"))).status).toBe(422);
    expect((await POST(request(JSON.stringify({ ...payload(), schemaVersion: 2 })))).status).toBe(422);
    expect((await POST(request("é".repeat(1048577)))).status).toBe(413);
    expect((await POST(request(JSON.stringify(payload()), "publish"))).status).toBe(400);
    expect((await POST(request(JSON.stringify(payload()), "new-edition", "paste", "https://evil.example"))).status).toBe(403);
    const large = payload();
    large.questions = Array.from({ length: 5001 }, (_, i) => ({ ...large.questions[1], id: `q-${i}` }));
    expect((await POST(request(JSON.stringify(large)))).status).toBe(422);
    expect(await counts()).toEqual(before);
  });
  it("accepts exactly 2 MiB and rejects invalid UTF-8 without repairing content", async () => {
    const data = payload();
    const json = JSON.stringify(data);
    const raw = json + " ".repeat(2097152 - Buffer.byteLength(json));
    const response = await POST(request(raw));
    expect(response.status).toBe(201);
    expect((await preview((await response.json()).id)).status).toBe(200);
    const invalid = new NextRequest("http://localhost/api/admin/import", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json", "x-import-action": "new-edition", "x-import-source": "file" }, body: new Uint8Array([0xff]) });
    expect((await POST(invalid)).status).toBe(400);
  });
  it("saves incomplete coverage only as a warned draft, still rejected by publish validation", async () => {
    const data = conjugationQuiz(); data.quiz.slug = payload().quiz.slug; data.questions.pop();
    const result = await (await POST(request(JSON.stringify(data)))).json();
    expect(result.success).toBe(true); expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].message).toContain("loro");
    expect(validateQuizJson(JSON.stringify((await (await preview(result.id)).json()).data), { mode: "publish" }).success).toBe(false);
  });
  it("requires an existing target for revision action and matching quiz metadata", async () => {
    const data = payload(); const before = await counts();
    expect((await POST(request(JSON.stringify(data), "draft-revision"))).status).toBe(409);
    expect(await counts()).toEqual(before);
    expect((await POST(request(JSON.stringify(data)))).status).toBe(201);
    data.quiz.title = "Un altro titolo"; data.edition.number = 2;
    const conflict = await POST(request(JSON.stringify(data)));
    expect(conflict.status).toBe(409); expect((await conflict.json()).errors[0].path).toBe("quiz");
  });
  it("rolls back parent rows when persistence fails late in the transaction", async () => {
    const data = payload();
    (data.questions[1] as { acceptedAnswers: string[] }).acceptedAnswers = [];
    const before = await counts();
    const result = await client.rpc("import_quiz_draft", { document: data, import_action: "new-edition", origin: "file", fingerprint: "a".repeat(64) });
    expect(result.error).not.toBeNull(); expect(await counts()).toEqual(before);
  });
  it("serializes concurrent collision/revision requests without overwrites", async () => {
    const data = payload(); const raw = JSON.stringify(data);
    const results = await Promise.all([POST(request(raw)), POST(request(raw))]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const revisions = await Promise.all([POST(request(raw, "draft-revision")), POST(request(raw, "draft-revision"))]);
    expect(revisions.map((r) => r.status)).toEqual([201, 201]);
    const rows = await fixture.db.query("select r.number from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=$1 order by r.number", [data.quiz.slug]);
    expect(rows.rows).toEqual([{ number: 1 }, { number: 2 }, { number: 3 }]);
  });
  it("imports 5000 questions, previews all pages and preserves input order", async () => {
    const data = payload();
    data.questions = Array.from({ length: 5000 }, (_, i) => ({ ...data.questions[1], id: `q-${4999 - i}` }));
    const response = await POST(request(JSON.stringify(data)));
    expect(response.status).toBe(201);
    const id = (await response.json()).id;
    const read = await preview(id);
    expect(read.status).toBe(200);
    expect((await read.json()).data.questions).toEqual(data.questions);
  }, 90000);
  it("rejects mixed primary categories through both import HTTP and direct RPC without partial writes", async () => {
    const data = payload();
    data.questions.push({ ...conjugationQuiz().questions[0], id: "foreign-family" });
    const before = await counts();
    const response = await POST(request(JSON.stringify(data)));
    expect(response.status).toBe(422);
    expect((await response.json()).errors.some((error: { path: string }) => error.path === "questions[2].metadata")).toBe(true);
    const direct = await client.rpc("import_quiz_draft", { document: data, import_action: "new-edition", origin: "paste", fingerprint: "a".repeat(64) });
    expect(direct.error?.code).toBe("23514");
    expect(await counts()).toEqual(before);
  });
  it("rejects changing an existing category by importing a draft revision", async () => {
    const original = payload();
    expect((await POST(request(JSON.stringify(original)))).status).toBe(201);
    const changed = conjugationQuiz(); changed.quiz = original.quiz;
    const before = await counts();
    const response = await POST(request(JSON.stringify(changed), "draft-revision"));
    expect(response.status).toBe(409);
    expect((await response.json()).errors[0].path).toBe("quiz");
    expect(await counts()).toEqual(before);
  });
  it("keeps published editions, original questions/keys and revision pointers unchanged", async () => {
    const before = (await fixture.db.query("select row_to_json(e) edition,row_to_json(r) revision from quiz_editions e join edition_revisions r on r.id=e.active_revision_id where e.visibility='published' order by e.id")).rows;
    const family = (await fixture.db.query("select slug,title,description,level from quizzes where slug='ripasso-sintetico'")).rows[0];
    const data = conjugationQuiz(); data.quiz = family; data.edition.number = 1;
    expect((await POST(request(JSON.stringify(data), "draft-revision"))).status).toBe(201);
    const after = (await fixture.db.query("select row_to_json(e) edition,row_to_json(r) revision from quiz_editions e join edition_revisions r on r.id=e.active_revision_id where e.visibility='published' order by e.id")).rows;
    expect(after).toEqual(before);
    expect((await preview(before[0].revision.id)).status).toBe(404);
    expect((await preview("invalid")).status).toBe(404);
    const guest = fixture.client();
    expect((await guest.from("quiz_editions").select("number").in("id", ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002", "30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000004", "30000000-0000-4000-8000-000000000005"])).data).toHaveLength(5);
  });
});
