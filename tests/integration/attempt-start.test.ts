import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { randomBytes, createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { POST } from "@/app/api/attempts/start/route";
import { startAttempt } from "@/lib/attempts/start";
import { ATTEMPT_LIFETIME_SECONDS, newAnonymousSession, SESSION_COOKIE, verifyAttempt } from "@/lib/attempts/envelope";
import { CONJUGATION_PERSONS, PRONOUN_CATEGORIES, LEGACY_PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { expandedPool, pronounQuiz } from "@/tests/fixtures/import-schema";
import { splitQuestionData, validateQuizJson } from "@/lib/validation/import-schema";

const endpoint = process.env.TEST_SUPABASE_URL!;
const key = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
if (!key) throw new Error("Set TEST_SUPABASE_PUBLISHABLE_KEY to the local anonymous key.");
const url = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || url.port !== "55422" || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) throw new Error("Use only the disposable local database.");
const db = new Client({ connectionString: url.href, ssl: false });
const client = createClient(endpoint, key, { auth: { persistSession: false, autoRefreshToken: false } });
const edition1 = "30000000-0000-4000-8000-000000000001";
const edition2 = "30000000-0000-4000-8000-000000000002";
const revision1 = "40000000-0000-4000-8000-000000000001";
const revision2 = "40000000-0000-4000-8000-000000000002";
const pronounEdition = "30000000-0000-4000-8000-000000000003";
const articleEdition = "30000000-0000-4000-8000-000000000005";
const generalEdition = "30000000-0000-4000-8000-000000000025";
const generalRevision = "40000000-0000-4000-8000-000000000025";
const extraEdition = "30000000-0000-4000-8000-000000000023";
const extraRevision = "40000000-0000-4000-8000-000000000023";
const replacementRevision = "40000000-0000-4000-8000-000000000024";
const session = newAnonymousSession();
const filters = { verb: ["andare"], tense: ["presente"] };
let previousSecret: string | undefined;

async function request(input: unknown, cookie?: string, extraHeaders: Record<string, string> = {}) {
  return POST(new NextRequest("http://localhost/api/attempts/start", {
    method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {}), ...extraHeaders },
    body: JSON.stringify(input),
  }));
}

beforeAll(async () => {
  previousSecret = process.env.ATTEMPT_SIGNING_SECRET;
  process.env.ATTEMPT_SIGNING_SECRET = randomBytes(32).toString("hex");
  await db.connect();
  expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows).toEqual([{ slug: "ripasso-sintetico" }]);
  // Separate ephemeral editions preserve primary-category identity while testing
  // expanded pronoun sampling and pagination of 1,005 article questions.
  const payload = expandedPool(pronounQuiz(), 5);
  payload.filters = [];
  const validated = validateQuizJson(JSON.stringify(payload), { mode: "publish" });
  expect(validated.success).toBe(true);
  await db.query("begin");
  try {
    await db.query("insert into public.quiz_editions(id,quiz_id,number) select $1,quiz_id,23 from public.quiz_editions where id=$2", [extraEdition, pronounEdition]);
    await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) values($1,$2,1,'Versione sintetica temporanea',$3)", [extraRevision, extraEdition, payload.edition.settings]);
    for (const [index, question] of payload.questions.entries()) {
      const { publicQuestion: q, protectedAnswer: a } = splitQuestionData(question);
      await db.query("insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values($1,$2,$3,$4,$5,$6,$7)",
        [extraRevision, q.id, index, q.type, q.prompt, q.metadata ?? {}, q.type === "multiple-choice" ? JSON.stringify(q.options) : null]);
      await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation) values($1,$2,$3,$4,$5)",
        [extraRevision, q.id, q.type, a.type === "text-input" ? a.acceptedAnswers : null, "IIP_PRIVATE_EXPLANATION_23"]);
    }
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [extraRevision]);
    await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [extraRevision, extraEdition]);
    await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) select $1,edition_id,2,'Versione sintetica corretta',settings from public.edition_revisions where id=$2", [replacementRevision, extraRevision]);
    await db.query("insert into public.revision_questions select $1,question_id,position,type,prompt,metadata,options from public.revision_questions where revision_id=$2", [replacementRevision, extraRevision]);
    await db.query("insert into public.revision_answer_keys select $1,question_id,type,correct_option_id,accepted_answers,explanation from public.revision_answer_keys where revision_id=$2", [replacementRevision, extraRevision]);
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [replacementRevision]);
    await db.query("insert into public.quiz_editions(id,quiz_id,number) select $1,quiz_id,25 from public.quiz_editions where id=$2", [generalEdition, articleEdition]);
    await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) values($1,$2,1,'Articoli sintetici temporanei',$3)", [generalRevision, generalEdition, payload.edition.settings]);
    await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      select $1,'general-'||n,n,'text-input','Completa la frase sintetica '||n,'{"category":"articoli"}'::jsonb from generate_series(0,1004) n`, [generalRevision]);
    await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation)
      select $1,'general-'||n,'text-input',array['IIP_PRIVATE_ANSWER_'||n],'IIP_PRIVATE_EXPLANATION_23' from generate_series(0,1004) n`, [generalRevision]);
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [generalRevision]);
    await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [generalRevision, generalEdition]);
    await db.query("commit");
  } catch (error) { await db.query("rollback"); throw error; }
}, 30000);

afterAll(async () => {
  try {
    // Owner-only cleanup of this test's immutable fixture, never application code.
    await db.query("begin");
    await db.query("set local session_replication_role='replica'");
    await db.query("delete from public.revision_answer_keys where revision_id=any($1::uuid[])", [[extraRevision, replacementRevision, generalRevision]]);
    await db.query("delete from public.revision_questions where revision_id=any($1::uuid[])", [[extraRevision, replacementRevision, generalRevision]]);
    await db.query("delete from public.edition_revisions where id=any($1::uuid[])", [[extraRevision, replacementRevision, generalRevision]]);
    await db.query("delete from public.quiz_editions where id=any($1::uuid[])", [[extraEdition, generalEdition]]);
    await db.query("commit");
  } finally {
    await db.end();
    if (previousSecret === undefined) delete process.env.ATTEMPT_SIGNING_SECRET;
    else process.env.ATTEMPT_SIGNING_SECRET = previousSecret;
  }
});

describe("attempt-start", () => {
  it("scopes homogeneous persisted editions by family without relying on client metadata or changing legacy callers", async () => {
    for (const [targetEdition, selection, count] of [
      [edition1, { family: ["conjugation"] }, 6],
      [pronounEdition, { family: ["pronouns"], category: ["direct-unstressed"] }, 8],
      [articleEdition, { family: ["grammar"], category: ["articoli"] }, 2],
    ] as const) {
      const result = await startAttempt(client, { editionId: targetEdition, filters: selection }, session);
      expect(result.questions).toHaveLength(count);
      expect(verifyAttempt(result.envelope, session).filters).toEqual(selection);
      const next = await startAttempt(client, { editionId: targetEdition, filters: selection, previousEnvelope: result.envelope }, session);
      expect(next.filters).toEqual(selection);
      expect(next.attemptId).not.toBe(result.attemptId);
      expect(next.envelope).not.toBe(result.envelope);
      expect(next.questions.map((q) => q.id)).not.toEqual(result.questions.map((q) => q.id));
      expect((await request({ editionId: targetEdition, filters: {}, previousEnvelope: result.envelope }, session)).status).toBe(400);
      for (const marker of ["acceptedAnswers", "correctOptionId", "explanation", "import_fingerprint"]) expect(JSON.stringify(result)).not.toContain(marker);
    }
  });
  it.each([
    { family: [] }, { family: ["pronouns", "conjugation"] }, { family: ["invented"] },
    { family: ["pronouns"], verb: ["andare"] }, { family: ["conjugation"], person: ["io"] },
    { family: ["grammar"] }, { family: ["grammar"], category: ["articoli", "direct-unstressed"] },
    { family: ["pronouns"], category: ["articoli"] }, { family: ["unclassified"] },
  ])("independently rejects unavailable or incompatible family selections: %j", async (selection) => {
    expect((await request({ editionId: edition1, filters: selection }, session)).status).toBe(400);
  });
  it("scopes all four complete pronoun categories to 32 questions without article leakage", async () => {
    for (const [categories, count] of [
      [Object.keys(PRONOUN_CATEGORIES), 32],
      [["direct-unstressed", "direct-stressed"], 16],
      [["direct-unstressed", "indirect-unstressed"], 16],
      [["indirect-stressed"], 8],
    ] as const) {
      const result = await startAttempt(client, { editionId: extraEdition, filters: { family: ["pronouns"], category: categories } }, session);
      expect(result.questions).toHaveLength(count);
      expect(result.questions.every((question) => (categories as readonly string[]).includes(question.metadata!.category!))).toBe(true);
    }
  });
  it("retry verifies prior session/context, issues a fresh envelope and independently samples and orders SQL candidates", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const first = await startAttempt(client, { editionId: edition1, filters }, session);
      const next = await startAttempt(client, { editionId: edition1, filters, previousEnvelope: first.envelope }, session);
      expect(next.attemptId).not.toBe(first.attemptId);
      expect(next.envelope).not.toBe(first.envelope);
      expect(next.filters).toEqual(first.filters);
      expect(next.edition.id).toBe(first.edition.id);
      const ids = first.questions.map((q) => q.id);
      // SQL candidate draws do not consume the injected JS shuffle RNG.
      // Exact constant-RNG ordering fallback has its own selected-set unit test.
      expect(next.questions.map((q) => q.id)).not.toEqual(ids);
      expect(new Set(next.questions.map(q => q.metadata!.person)).size).toBe(6);
      expect(verifyAttempt(next.envelope, session).attemptId).toBe(next.attemptId);
      for (const [input, cookie] of [
        [{ editionId: edition1, filters, previousEnvelope: first.envelope }, newAnonymousSession()],
        [{ editionId: edition1, filters, previousEnvelope: first.envelope + "x" }, session],
        [{ editionId: edition2, filters, previousEnvelope: first.envelope }, session],
        [{ editionId: edition1, filters: {}, previousEnvelope: first.envelope }, session],
      ] as const) {
        const denied = await request(input, cookie);
        expect(denied.status).toBe(400);
        expect(await denied.text()).not.toContain("correctAnswers");
      }
    } finally { random.mockRestore(); }
  });

  it("starts anonymously through the route and sets an HttpOnly same-site session cookie", async () => {
    const response = await request({ editionId: edition1, filters });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const cookie = response.cookies.get(SESSION_COOKIE)!;
    expect(cookie.httpOnly).toBe(true); expect(cookie.sameSite).toBe("strict"); expect(cookie.path).toBe("/");
    const result = await response.json();
    const context = verifyAttempt(result.envelope, cookie.value);
    expect(context.editionId).toBe(edition1); expect(context.revisionId).toBe(revision1);
    expect(context.filters).toEqual(filters);
    expect(context.items.map((item) => item.questionId)).toEqual(result.questions.map((q: { id: string }) => q.id));
    expect(context.expiresAt - context.createdAt).toBe(ATTEMPT_LIFETIME_SECONDS);
    const repeated = await request({ editionId: edition1, filters }, cookie.value);
    expect(repeated.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect((await repeated.json()).attemptId).not.toBe(result.attemptId);
  });
  it("pins independent editions and their current published revisions, never working drafts", async () => {
    const first = await startAttempt(client, { editionId: edition1, filters: {} }, session);
    const second = await startAttempt(client, { editionId: edition2, filters: {} }, session);
    expect(first.revisionId).toBe(revision1); expect(second.revisionId).toBe(revision2);
    expect(first.edition.number).toBe(1); expect(second.edition.number).toBe(2);
    expect(first.questions).toHaveLength(6); expect(second.questions).toHaveLength(6);
    const rows = (await db.query("select question_id from public.revision_questions where revision_id=$1", [revision1])).rows;
    expect(first.questions.every((q) => rows.some((r) => r.question_id === q.id))).toBe(true);
  });
  it("uses the active published revision for new starts while retaining previously pinned IDs", async () => {
    const original = await startAttempt(client, { editionId: extraEdition, filters: { category: ["direct-unstressed"] } }, session);
    try {
      await db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [replacementRevision, extraEdition]);
      const next = await startAttempt(client, { editionId: extraEdition, filters: { category: ["direct-unstressed"] } }, session);
      expect(next.revisionId).toBe(replacementRevision);
      expect(next.edition.title).toBe("Versione sintetica corretta");
      expect(verifyAttempt(original.envelope, session).revisionId).toBe(extraRevision);
    } finally { await db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [extraRevision, extraEdition]); }
  });
  it("samples exactly six distinct conjugation persons from the expanded pool", async () => {
    const result = await startAttempt(client, { editionId: edition1, filters }, session);
    expect(result.questions).toHaveLength(6);
    expect(result.questions.map((q) => q.metadata?.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
    expect(result.questions.every((q) => q.metadata?.verb === "andare" && q.metadata.tense === "presente")).toBe(true);
    expect((await db.query("select count(*) from public.revision_questions where revision_id=$1 and metadata->>'verb'='andare'", [revision1])).rows[0].count).toBe("30");
  });
  it.each([1, 2, 3, 4])("selects eight variants per category from five questions per slot (%i categories)", async (count) => {
    const categories = Object.keys(PRONOUN_CATEGORIES).slice(0, count);
    const result = await startAttempt(client, { editionId: extraEdition, filters: { category: categories } }, session);
    expect(result.questions).toHaveLength(8 * count);
    for (const category of categories) expect(result.questions.filter((q) => q.metadata?.category === category)
      .map((q) => q.metadata?.pronounVariant).sort()).toEqual(Object.keys(LEGACY_PRONOUN_VARIANTS).sort());
  });
  it("retains all 1,005 eligible general grammar questions across API pages", async () => {
    const result = await startAttempt(client, { editionId: generalEdition, filters: { category: ["articoli"] } }, session);
    expect(result.questions).toHaveLength(1005);
    expect(new Set(verifyAttempt(result.envelope, session).items.map((i) => i.questionId)).size).toBe(1005);
  });
  it("pins multiple-choice option display order with only public option fields", async () => {
    const result = await startAttempt(client, { editionId: pronounEdition, filters: { category: ["direct-unstressed"] } }, session);
    const context = verifyAttempt(result.envelope, session);
    expect(result.questions.some((q) => q.type === "multiple-choice")).toBe(true);
    for (const q of result.questions) if (q.type === "multiple-choice") {
      expect(context.items.find((i) => i.questionId === q.id)?.optionIds).toEqual(q.options.map((o) => o.id));
      for (const option of q.options) expect(Object.keys(option).sort()).toEqual(["id", "text"]);
    }
  });
  it.each([
    null, {}, { editionId: "invalid", filters: {} }, { editionId: edition1, filters: { unknown: ["x"] } },
    { editionId: edition1, filters: { verb: "andare" } }, { editionId: edition1, filters: { person: ["lui"] } },
    { editionId: edition1, filters: { verb: ["andare", "andare"] } },
    { editionId: edition1, filters, questionIds: ["forged"] }, { editionId: edition1, filters, revisionId: revision2 },
    { editionId: edition1, filters, score: 100 }, { editionId: edition1, filters, correctOptionId: "a" },
  ])("rejects invalid input and client-supplied authoritative fields: %j", async (input) => {
    const response = await request(input, session);
    expect(response.status).toBe(400); expect((await response.json()).error).toBe("I parametri del tentativo non sono validi.");
  });
  it.each([{ category: [] }, { category: ["non-esiste"] }, { ...filters, person: ["io"] }, { category: ["direct-unstressed"], pronounVariant: ["io"] }, { verb: ["andare"], category: ["articoli"] }])(
    "rejects empty, unknown and incomplete filtered selections: %j", async (selection) => {
      expect((await request({ editionId: edition1, filters: selection }, session)).status).toBe(400);
    });
  it("does not let a draft revision UUID stand in for an edition", async () => {
    expect((await request({ editionId: "40000000-0000-4000-8000-000000000003", filters: {} }, session)).status).toBe(404);
    expect((await request({ editionId: "30000000-0000-4000-8000-999999999999", filters: {} }, session)).status).toBe(404);
  });
  it.each(["unpublished", "archived"])("blocks new %s starts but preserves an existing envelope until expiry", async (visibility) => {
    const started = await startAttempt(client, { editionId: edition1, filters }, session);
    try {
      await db.query("update public.quiz_editions set visibility=$1 where id=$2", [visibility, edition1]);
      expect((await request({ editionId: edition1, filters }, session)).status).toBe(404);
      expect((await request({ editionId: edition2, filters }, session)).status).toBe(201);
      expect(verifyAttempt(started.envelope, session).revisionId).toBe(revision1);
    } finally { await db.query("update public.quiz_editions set visibility='published' where id=$1", [edition1]); }
  });
  it("rejects forged signatures, altered IDs, order, filters and timestamps", async () => {
    const result = await startAttempt(client, { editionId: edition1, filters }, session);
    const [payload, signature] = result.envelope.split(".");
    const original = JSON.parse(Buffer.from(payload, "base64url").toString());
    const variants = [
      { ...original, revisionId: revision2 }, { ...original, editionId: edition2 },
      { ...original, items: original.items.slice(1) }, { ...original, items: [...original.items, { questionId: "forged" }] },
      { ...original, items: [...original.items].reverse() }, { ...original, filters: {} }, { ...original, expiresAt: original.expiresAt + 1000 },
    ];
    for (const variant of variants) expect(() => verifyAttempt(`${Buffer.from(JSON.stringify(variant)).toString("base64url")}.${signature}`, session)).toThrow("Il tentativo non è valido");
    for (const envelope of ["", "not-a-token", `${payload}.${"A".repeat(43)}`, `${result.envelope}.extra`]) {
      expect(() => verifyAttempt(envelope, session)).toThrow("Il tentativo non è valido");
    }
  });
  it("rejects wrong/missing sessions, future issuance and expiry at the exact boundary", async () => {
    const result = await startAttempt(client, { editionId: edition1, filters }, session);
    for (const other of [undefined, "invalid", newAnonymousSession()]) expect(() => verifyAttempt(result.envelope, other)).toThrow("Il tentativo non è valido");
    expect(() => verifyAttempt(result.envelope, session, result.createdAt - 1)).toThrow("Il tentativo non è valido");
    expect(verifyAttempt(result.envelope, session, result.expiresAt - 1).attemptId).toBe(result.attemptId);
    expect(() => verifyAttempt(result.envelope, session, result.expiresAt)).toThrow("Il tentativo non è valido");
  });
  it("validates signed context structure as well as the signature", async () => {
    const result = await startAttempt(client, { editionId: edition1, filters }, session);
    const original = JSON.parse(Buffer.from(result.envelope.split(".")[0], "base64url").toString());
    for (const context of [{ ...original, items: [] }, { ...original, items: [original.items[0], original.items[0]] }, { ...original, acceptedAnswers: ["private"] }, { ...original, expiresAt: original.expiresAt + 1 }]) {
      const payload = Buffer.from(JSON.stringify(context)).toString("base64url");
      const signature = createHmac("sha256", Buffer.from(process.env.ATTEMPT_SIGNING_SECRET!, "hex")).update(`iip-attempt-v1\0${payload}`).digest("base64url");
      expect(() => verifyAttempt(`${payload}.${signature}`, session)).toThrow("Il tentativo non è valido");
    }
  });
  it("never returns keys, explanations, session credentials, provenance or signing secrets", async () => {
    const result = await startAttempt(client, { editionId: extraEdition, filters: {} }, session);
    const text = JSON.stringify(result) + Buffer.from(result.envelope.split(".")[0], "base64url").toString();
    for (const marker of ["correctOptionId", "acceptedAnswers", "explanation", "correct_option_id", "accepted_answers", "IIP_PRIVATE_", "edited_by", "import_origin", "import_fingerprint", session, process.env.ATTEMPT_SIGNING_SECRET!]) expect(text).not.toContain(marker);
    expect((await client.from("revision_answer_keys").select("*")).error).not.toBeNull();
  });
  it("bounds request bodies and rejects malformed JSON, wrong media and cross-origin starts", async () => {
    expect((await request({ editionId: edition1, filters }, session, { origin: "http://127.0.0.1", host: "127.0.0.1" })).status).toBe(201);
    expect((await request({ editionId: edition1, filters }, session, { origin: "https://localhost", host: "localhost" })).status).toBe(403);
    expect((await request({ editionId: edition1, filters }, session, { origin: "https://other.invalid" })).status).toBe(403);
    expect((await request({ editionId: edition1, filters }, session, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await request({}, session, { "content-type": "text/plain" })).status).toBe(415);
    expect((await POST(new NextRequest("http://localhost/api/attempts/start", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }))).status).toBe(400);
    expect((await request({ extra: "x".repeat(65536) }, session)).status).toBe(413);
  });
  it("fails closed without a valid signing secret and translates provider failures", async () => {
    const secret = process.env.ATTEMPT_SIGNING_SECRET;
    try {
      delete process.env.ATTEMPT_SIGNING_SECRET;
      const response = await request({ editionId: edition1, filters }, session);
      expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: "Non è stato possibile iniziare il test. Riprova tra poco." });
    } finally { process.env.ATTEMPT_SIGNING_SECRET = secret; }
    const failed = createClient(endpoint, key!, { global: { fetch: async () => new Response('{"message":"PRIVATE_PROVIDER_DETAIL"}', { status: 400 }) } });
    await expect(startAttempt(failed, { editionId: edition1, filters }, session)).rejects.toThrow("Non è stato possibile iniziare il test.");
  });
});
