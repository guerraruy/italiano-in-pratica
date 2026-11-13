import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { createHmac, randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { POST } from "@/app/api/attempts/submit/route";
import { startAttempt } from "@/lib/attempts/start";
import { issueAttempt, newAnonymousSession, SESSION_COOKIE } from "@/lib/attempts/envelope";
import { submitAttempt } from "@/lib/attempts/submit";
import { attemptMessages } from "@/lib/attempts/errors";
import type { PublicQuestion } from "@/lib/quiz/public-question";

const endpoint = process.env.TEST_SUPABASE_URL!;
const publicKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
if (!publicKey || !serviceKey) throw new Error("Supply disposable local public and service keys explicitly.");
const url = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || url.port !== "55422" || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) throw new Error("Use only the disposable local database.");
const db = new Client({ connectionString: url.href, ssl: false });
const client = createClient(endpoint, publicKey, { auth: { persistSession: false } });
const edition = "30000000-0000-4000-8000-000000000042";
const revision = "40000000-0000-4000-8000-000000000042";
const replacement = "40000000-0000-4000-8000-000000000043";
const session = newAnonymousSession();
const savedEnv = { ...process.env };
let started: Awaited<ReturnType<typeof startAttempt>>;
const accepted: Record<string, string[]> = { gender: ["sono andato", "sono andata"], accent: ["è l'amica"] };
const explanation = "Spiegazione sintetica riservata 24.";
const questions: PublicQuestion[] = [
  { id: "choice", type: "multiple-choice", prompt: "Completa la frase.", options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }] },
  { id: "gender", type: "text-input", prompt: "Coniuga andare." },
  { id: "accent", type: "text-input", prompt: "Completa la frase con accento e apostrofo." },
];
function answers() { return started.questions.map((q) => ({ questionId: q.id, answer: q.id === "choice" ? "a" : accepted[q.id][0] })); }
async function request(input: unknown, cookie: string | undefined = session, headers: Record<string, string> = {}) {
  return POST(new NextRequest("http://localhost/api/attempts/submit", {
    method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {}), ...headers }, body: JSON.stringify(input),
  }));
}
async function denied(input: unknown, cookie = session, status = 400) {
  const response = await request(input, cookie);
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const body = await response.json();
  expect(Object.keys(body)).toEqual(["error"]);
  expect(Object.values(attemptMessages)).toContain(body.error);
  const text = JSON.stringify(body);
  for (const marker of [explanation, "sono andato", "sono andata", "correctAnswers", "acceptedAnswers", serviceKey!, session]) expect(text).not.toContain(marker);
}
beforeAll(async () => {
  process.env.ATTEMPT_SIGNING_SECRET = randomBytes(32).toString("hex");
  process.env.NEXT_PUBLIC_SUPABASE_URL = endpoint;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  await db.connect();
  expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows).toEqual([{ slug: "ripasso-sintetico" }]);
  await db.query("begin");
  try {
    await db.query("insert into public.quiz_editions(id,quiz_id,number) select $1,id,42 from public.quizzes where slug='articoli'", [edition]);
    for (const [index, id] of [revision, replacement].entries()) {
      await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) values($1,$2,$3,'Versione sintetica',$4)", [id, edition, index + 1, { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" }]);
      for (const [position, q] of questions.entries()) {
        await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,options,metadata) values($1,$2,$3,$4,$5,$6,'{"category":"articoli"}'::jsonb)`, [id, q.id, position, q.type, q.prompt, q.type === "multiple-choice" ? JSON.stringify(q.options) : null]);
        await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation) values($1,$2,$3,$4,$5,$6)", [id, q.id, q.type, q.type === "multiple-choice" ? (index ? "b" : "a") : null, q.type === "text-input" ? (index ? ["risposta corretta nuova"] : accepted[q.id]) : null, explanation]);
      }
      await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [id]);
    }
    await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
    await db.query("commit");
  } catch (error) { await db.query("rollback"); throw error; }
  started = await startAttempt(client, { editionId: edition, filters: {} }, session);
});
afterAll(async () => {
  try {
    await db.query("begin");
    await db.query("set local session_replication_role='replica'");
    await db.query("delete from public.revision_answer_keys where revision_id=any($1::uuid[])", [[revision, replacement]]);
    await db.query("delete from public.revision_questions where revision_id=any($1::uuid[])", [[revision, replacement]]);
    await db.query("delete from public.edition_revisions where id=any($1::uuid[])", [[revision, replacement]]);
    await db.query("delete from public.quiz_editions where id=$1", [edition]);
    await db.query("commit");
  } finally {
    await db.end();
    for (const name of ["ATTEMPT_SIGNING_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (savedEnv[name] === undefined) delete process.env[name]; else process.env[name] = savedEnv[name];
    }
  }
});

describe("grading", () => {
  it("grades a family-scoped signed attempt with the unchanged exact-revision scorer", async () => {
    const scoped = await startAttempt(client, { editionId: edition, filters: { family: ["grammar"], category: ["articoli"] } }, session);
    const response = await request({ envelope: scoped.envelope, answers: scoped.questions.map((q) => ({ questionId: q.id, answer: q.id === "choice" ? "a" : accepted[q.id][0] })) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ total: 3, attempted: 3, correct: 3, percentage: 100 });
  });
  it("grades an anonymous completed attempt, preserving order, raw responses, alternatives and explanations", async () => {
    const submitted = answers().reverse().map((a) => a.questionId === "gender" ? { ...a, answer: "  SONO \t ANDATA  " } : a);
    const response = await request({ envelope: started.envelope, answers: submitted });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toBeNull();
    const result = await response.json();
    expect(result).toMatchObject({ total: 3, attempted: 3, correct: 3, percentage: 100 });
    expect(result.items.map((i: { questionId: string }) => i.questionId)).toEqual(started.questions.map((q) => q.id));
    expect(result.items.find((i: { questionId: string }) => i.questionId === "gender")).toEqual({ questionId: "gender", type: "text-input", answer: "  SONO \t ANDATA  ", correctAnswers: accepted.gender, correct: true, explanation });
    expect(result.items.find((i: { questionId: string }) => i.questionId === "choice").correctAnswers).toEqual(["a"]);
    expect((await db.query("select count(*) from public.attempts where edition_id=$1", [edition])).rows[0].count).toBe("0");
  });
  it.each([
    ["E\u0300   L'AMICA", true], ["e l'amica", false], ["è lamica", false], ["è l’amica", false], ["è l'amico", false],
  ])("applies NFC, Italian case/whitespace and preserves accents/apostrophes: %s", async (answer, correct) => {
    const result = await submitAttempt({ envelope: started.envelope, answers: answers().map((a) => a.questionId === "accent" ? { ...a, answer } : a) }, session);
    expect(result.items.find((i) => i.questionId === "accent")?.correct).toBe(correct);
    expect(result.correct).toBe(correct ? 3 : 2);
    expect(result.percentage).toBe(correct ? 100 : 2 / 3 * 100);
  });
  it("scores a valid incorrect option and returns identical results for repeated submissions", async () => {
    const input = { envelope: started.envelope, answers: answers().map((a) => a.questionId === "choice" ? { ...a, answer: "b" } : a) };
    const first = await (await request(input)).json();
    expect(first.correct).toBe(2); expect(first.percentage).toBe(2 / 3 * 100);
    expect(await (await request(input)).json()).toEqual(first);
  });
  it.each(["", " \t\n"])("grades explicit blank responses %j as incorrect without changing their bytes", async (blank) => {
    const response = await request({ envelope: started.envelope, answers: answers().map(a => ({ ...a, answer: blank })) });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ total: 3, attempted: 0, correct: 0, percentage: 0 });
    expect(result.items.every((item: {answer: string; correct: boolean}) => item.answer === blank && !item.correct)).toBe(true);
  });
  it("rejects missing, duplicate, foreign, invalid options/types and excessive responses without keys", async () => {
    for (const submitted of [
      [], answers().slice(1), [...answers(), answers()[0]], [answers()[0], answers()[0], answers()[2]],
      [...answers(), { questionId: "foreign", answer: "a" }],
      answers().map((a) => a.questionId === "choice" ? { ...a, answer: "foreign" } : a),
      answers().map((a) => ({ ...a, questionId: "foreign" })),
      answers().map((a) => ({ ...a, answer: null })), answers().map((a) => ({ ...a, answer: ["a"] })),
      answers().map((a) => ({ ...a, answer: "x".repeat(10001) })),
      answers().map((a) => ({ ...a, correct: true })),
    ]) await denied({ envelope: started.envelope, answers: submitted });
    for (const input of [null, {}, { envelope: 1, answers: answers() }, { envelope: started.envelope, answers: "a" }]) await denied(input);
  });
  it.each([{ score: 100 }, { correct: true }, { userId: "forged" }, { accountId: "forged" }, { revisionId: replacement }, { questionIds: ["choice"] }])("rejects client authority fields %j", async (extra) => {
    await denied({ envelope: started.envelope, answers: answers(), ...extra });
  });
  it("rejects modified, malformed, expired, future-issued and wrong-session envelopes", async () => {
    const old = issueAttempt(edition, revision, {}, questions, session, Math.floor(Date.now() / 1000) - 7200).envelope;
    const future = issueAttempt(edition, revision, {}, questions, session, Math.floor(Date.now() / 1000) + 60).envelope;
    const [payload, signature] = started.envelope.split(".");
    const context = JSON.parse(Buffer.from(payload, "base64url").toString());
    for (const change of [{ revisionId: replacement }, { editionId: replacement }, { items: [{ questionId: "foreign" }] }]) {
      await denied({ envelope: `${Buffer.from(JSON.stringify({ ...context, ...change })).toString("base64url")}.${signature}`, answers: answers() });
    }
    const badPayload = Buffer.from(JSON.stringify({ ...context, items: [] })).toString("base64url");
    const badSigned = `${badPayload}.${createHmac("sha256", Buffer.from(process.env.ATTEMPT_SIGNING_SECRET!, "hex")).update(`iip-attempt-v1\0${badPayload}`).digest("base64url")}`;
    for (const envelope of ["invalid", old, future, badSigned, `${payload}.${"A".repeat(43)}`]) await denied({ envelope, answers: answers() });
    for (const cookie of ["", "invalid", newAnonymousSession()]) await denied({ envelope: started.envelope, answers: answers() }, cookie);
  });
  it("grades original revision after correction, unpublication and archive; new starts use corrected keys", async () => {
    try {
      await db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [replacement, edition]);
      const next = await startAttempt(client, { editionId: edition, filters: {} }, session);
      expect(next.revisionId).toBe(replacement);
      expect((await submitAttempt({ envelope: next.envelope, answers: answers() }, session)).correct).toBe(0);
      for (const visibility of ["published", "unpublished", "archived"]) {
        await db.query("update public.quiz_editions set visibility=$1 where id=$2", [visibility, edition]);
        expect((await submitAttempt({ envelope: started.envelope, answers: answers() }, session)).correct).toBe(3);
      }
    } finally { await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]); }
  });
  it("denies browser RPC/key access and service direct table access", async () => {
    const rpc = { pinned_edition: edition, pinned_revision: revision, selected_questions: ["gender"] };
    expect((await client.from("revision_answer_keys").select("*")).error).not.toBeNull();
    expect((await client.rpc("get_attempt_grading_items", rpc)).error).not.toBeNull();
    const trusted = createClient(endpoint, serviceKey!, { auth: { persistSession: false } });
    expect((await trusted.from("revision_answer_keys").select("*")).error).not.toBeNull();
    for (const role of ["anon", "authenticated"]) {
      const result = await db.query("select has_function_privilege($1,'public.get_attempt_grading_items(uuid,uuid,text[])','execute') as allowed", [role]);
      expect(result.rows[0].allowed).toBe(false);
    }
    expect((await trusted.rpc("get_attempt_grading_items", { ...rpc, pinned_edition: replacement })).data).toEqual([]);
  });
  it("fails closed for unavailable revisions or inconsistent signed selections", async () => {
    for (const [editionId, revisionId, selected, status] of [
      [replacement, revision, questions, 410],
      [edition, "40000000-0000-4000-8000-000000000003", questions, 410],
      [edition, revision, [{ id: "foreign", type: "text-input", prompt: "Domanda." }], 410],
      [edition, revision, [{ id: "choice", type: "text-input", prompt: "Domanda." }], 503],
    ] as Array<[string, string, PublicQuestion[], number]>) {
      const envelope = issueAttempt(editionId, revisionId, {}, selected, session).envelope;
      await denied({ envelope, answers: selected.map((q) => ({ questionId: q.id, answer: q.type === "multiple-choice" ? "a" : "risposta" })) }, session, status);
    }
  });
  it("contains no protected data before submission", () => {
    const publicData = JSON.stringify(started) + Buffer.from(started.envelope.split(".")[0], "base64url").toString();
    for (const marker of [explanation, "sono andato", "correctOptionId", "acceptedAnswers", "explanation", serviceKey!, session]) expect(publicData).not.toContain(marker);
  });
  it("does not fetch keys for invalid submissions and translates provider/missing configuration failures", async () => {
    const factory = vi.fn(() => client);
    await expect(submitAttempt({ envelope: started.envelope, answers: [] }, session, factory)).rejects.toThrow(attemptMessages.submission);
    await expect(submitAttempt({ envelope: "invalid", answers: answers() }, session, factory)).rejects.toThrow(attemptMessages.envelope);
    expect(factory).not.toHaveBeenCalled();
    const failed = createClient(endpoint, publicKey!, { global: { fetch: async () => new Response('{"message":"PRIVATE_PROVIDER_DETAIL"}', { status: 500 }) } });
    await expect(submitAttempt({ envelope: started.envelope, answers: answers() }, session, () => failed)).rejects.toThrow(attemptMessages.gradingService);
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      await denied({ envelope: started.envelope, answers: answers() }, session, 503);
    } finally { process.env.SUPABASE_SERVICE_ROLE_KEY = secret; }
    const signingSecret = process.env.ATTEMPT_SIGNING_SECRET;
    try {
      delete process.env.ATTEMPT_SIGNING_SECRET;
      await denied({ envelope: started.envelope, answers: answers() }, session, 503);
    } finally { process.env.ATTEMPT_SIGNING_SECRET = signingSecret; }
  });
  it("enforces streaming size, JSON media, parse, origin and fetch metadata checks", async () => {
    const input = { envelope: started.envelope, answers: answers() };
    expect((await request(input, session, { origin: "http://127.0.0.1", host: "127.0.0.1" })).status).toBe(200);
    expect((await request(input, session, { origin: "https://other.invalid" })).status).toBe(403);
    expect((await request(input, session, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await request(input, session, { "content-type": "text/plain" })).status).toBe(415);
    expect((await request({ extra: "x".repeat(2 * 1024 * 1024) })).status).toBe(413);
    expect((await POST(new NextRequest("http://localhost/api/attempts/submit", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }))).status).toBe(400);
  });
});
