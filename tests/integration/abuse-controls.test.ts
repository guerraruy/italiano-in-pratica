import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ signUp: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
import { POST as grade } from "@/app/api/attempts/submit/route";
import { startAttempt } from "@/lib/attempts/start";
import { newAnonymousSession, SESSION_COOKIE } from "@/lib/attempts/envelope";
import { POST as adminLogin } from "@/app/api/auth/login/route";
import { POST as learnerLogin } from "@/app/api/auth/learner-login/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { guardAbuse, guardAttempt } from "@/lib/abuse/limits";
import { bucketHash } from "@/lib/abuse/identity";
const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
const keys: string[] = [];
const key = () => { const k = randomBytes(32).toString("hex"); keys.push(k); return k; };
const rpc = (bucket: string, maximum = 3, seconds = 600) => db.query("select * from public.consume_abuse_limit($1,$2,$3)", [bucket, maximum, seconds]).then(r => r.rows[0]);
beforeAll(async () => { await db.connect(); });
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await db.query("delete from private.abuse_counters where bucket=any($1)", [keys]); await db.end(); });
describe("abuse-controls atomic shared PostgreSQL quotas", () => {
  it("allows below/exact threshold, denies the next request and returns remaining database wait", async () => {
    const k = key();
    for (let i = 0; i < 3; i++) expect(await rpc(k)).toEqual({ allowed: true, retry_after: 0 });
    const denied = await rpc(k); expect(denied.allowed).toBe(false); expect(denied.retry_after).toBeGreaterThan(0); expect(denied.retry_after).toBeLessThanOrEqual(600);
    expect((await rpc(k)).retry_after).toBeLessThanOrEqual(denied.retry_after);
  });
  it("resets an expired window using database time without retaining negative/old counts", async () => {
    const k = key(); await rpc(k, 1); await rpc(k, 1);
    await db.query("update private.abuse_counters set window_start=window_start-600 where bucket=$1", [k]);
    expect(await rpc(k, 1)).toEqual({ allowed: true, retry_after: 0 });
    expect((await db.query("select hits from private.abuse_counters where bucket=$1", [k])).rows[0].hits).toBe(1);
  });
  it("expires a real one-second database window without process-local clock state", async () => {
    const k = key(); await rpc(k, 1, 1);
    let denied = await rpc(k, 1, 1);
    if (denied.allowed) denied = await rpc(k, 1, 1); // A boundary may have passed between the first two calls.
    expect(denied).toEqual({ allowed: false, retry_after: 1 });
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(await rpc(k, 1, 1)).toEqual({ allowed: true, retry_after: 0 });
  });
  it("keeps distinct identities independent", async () => {
    const a = key(), b = key(); await rpc(a, 1); expect((await rpc(a, 1)).allowed).toBe(false); expect((await rpc(b, 1)).allowed).toBe(true);
  });
  it("serializes parallel requests from multiple independent server clients", async () => {
    const k = key();
    const clients = Array.from({ length: 24 }, () => createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }));
    const results = await Promise.all(clients.map(c => c.rpc("consume_abuse_limit", { bucket_key: k, max_requests: 7, seconds: 600 })));
    expect(results.every(r => !r.error)).toBe(true);
    expect(results.filter(r => r.data[0].allowed)).toHaveLength(7);
    expect((await db.query("select hits from private.abuse_counters where bucket=$1", [k])).rows[0].hits).toBe(8);
    expect(results.filter(r => !r.data[0].allowed).every(r => r.data[0].retry_after > 0)).toBe(true);
  });
  it("cleans expired counters only, safely and with a 100-row bound", async () => {
    const expired = Array.from({ length: 105 }, key), live = key();
    await db.query("insert into private.abuse_counters select unnest($1::text[]),600,0,1,now()-interval '1 day'", [expired]);
    await rpc(live);
    expect((await db.query("select count(*)::int n from private.abuse_counters where bucket=any($1)", [expired])).rows[0].n).toBe(5);
    expect((await db.query("select public.cleanup_abuse_counters() n")).rows[0].n).toBe(5);
    expect((await db.query("select count(*)::int n from private.abuse_counters where bucket=any($1)", [expired])).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from private.abuse_counters where bucket=$1", [live])).rows[0].n).toBe(1);
  });
  it("cleanup skips a concurrently locked expired row, then removes it after release", async () => {
    const expired = key(), live = key(); await rpc(live);
    await db.query("insert into private.abuse_counters values($1,600,0,1,now()-interval '1 day')", [expired]);
    const locker = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await locker.connect();
    try {
      await locker.query("begin"); await locker.query("select 1 from private.abuse_counters where bucket=$1 for update", [expired]);
      await db.query("select public.cleanup_abuse_counters()");
      expect((await db.query("select count(*)::int n from private.abuse_counters where bucket=any($1)", [[expired, live]])).rows[0].n).toBe(2);
      await locker.query("rollback");
      await db.query("select public.cleanup_abuse_counters()");
      expect((await db.query("select bucket from private.abuse_counters where bucket=any($1)", [[expired, live]])).rows).toEqual([{ bucket: live }]);
    } finally { await locker.query("rollback"); await locker.end(); }
  });
  it.each(["anon", "authenticated", "service_role"])("denies direct counter manipulation by %s", async role => {
    await db.query("begin");
    try { await db.query(`set local role ${role}`); await expect(db.query("select * from private.abuse_counters")).rejects.toMatchObject({ code: "42501" }); }
    finally { await db.query("rollback"); }
  });
  it.each(["anon", "authenticated"])("denies quota RPC/cleanup execution by %s", async role => {
    for (const sql of ["select public.cleanup_abuse_counters()", `select public.consume_abuse_limit('${key()}',3,600)`]) {
      await db.query("begin"); try { await db.query(`set local role ${role}`); await expect(db.query(sql)).rejects.toMatchObject({ code: "42501" }); } finally { await db.query("rollback"); }
    }
  });
  it("rejects unbounded/invalid quota arguments", async () => {
    for (const [maximum, seconds] of [[0, 60], [100001, 60], [2, 0], [2, 86401]]) await expect(rpc(key(), maximum, seconds)).rejects.toMatchObject({ code: "22023" });
  });
  it("bounds signup media, malformed JSON and oversized transport before Auth", async () => {
    const request = (body: string, type = "application/json") => new NextRequest("http://localhost/api/auth/signup", { method: "POST", headers: { origin: "http://localhost", "content-type": type }, body });
    expect((await signup(request("{"))).status).toBe(400);
    expect((await signup(request("{}", "text/plain"))).status).toBe(415);
    expect((await signup(request("x".repeat(16385)))).status).toBe(413);
    expect(auth.signUp).not.toHaveBeenCalled();
  });
  it("returns real signup 429 across cookie rotation and forged forwarding headers without calling Auth", async () => {
    vi.stubEnv("VERCEL", "1"); vi.stubEnv("ATTEMPT_SIGNING_SECRET", randomBytes(32).toString("hex"));
    keys.push(bucketHash("signup:ip", "192.0.2.123"));
    const make = (i: number) => new NextRequest("http://localhost/api/auth/signup", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json", "x-vercel-forwarded-for": "192.0.2.123", "x-forwarded-for": `198.51.100.${i}`, cookie: `iip-session=${randomBytes(32).toString("hex")}` }, body: "{}" });
    for (let i = 0; i < 10; i++) expect((await signup(make(i))).status).toBe(400);
    const response = await signup(make(11)); expect(response.status).toBe(429); expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await response.text()).not.toMatch(/192\.0\.2|bucket|password|stack/); expect(auth.signUp).not.toHaveBeenCalled();
  });
  it("both login routes share the real IP quota despite forged loopback headers", async () => {
    vi.stubEnv("VERCEL", "1"); vi.stubEnv("ATTEMPT_SIGNING_SECRET", randomBytes(32).toString("hex"));
    keys.push(bucketHash("login:ip", "192.0.2.126"));
    const request = () => new NextRequest("http://localhost/api/auth/login", { method: "POST", headers: {
      origin: "http://localhost", "content-type": "application/json", host: "localhost",
      "x-forwarded-for": "127.0.0.1", "x-real-ip": "::1", "x-vercel-forwarded-for": "192.0.2.126",
    }, body: "{}" });
    for (let i = 0; i < 30; i++) expect((await (i % 2 ? learnerLogin : adminLogin)(request())).status).toBe(400);
    for (const route of [adminLogin, learnerLogin]) {
      const response = await route(request()); expect(response.status).toBe(429);
      expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
      expect(await response.text()).not.toMatch(/192\.0\.2|bucket|stack|127\.0\.0/);
    }
  });
  it("limits authenticated writes by user as well as IP", async () => {
    vi.stubEnv("VERCEL", "1"); vi.stubEnv("ATTEMPT_SIGNING_SECRET", randomBytes(32).toString("hex"));
    const user = randomUUID(), ip = "192.0.2.124";
    keys.push(bucketHash("admin:ip", ip), bucketHash("admin:user", user));
    const bucket = bucketHash("admin:user", user);
    const request = new NextRequest("http://localhost", { headers: { "x-vercel-forwarded-for": ip } });
    let response;
    for (let i = 0; i < 2 && !response; i++) {
      // Refill once if the network call happens to cross the window boundary.
      await db.query(`insert into private.abuse_counters values($1,10,floor(extract(epoch from now())/10)*10,30,now()+interval '1 day')
        on conflict (bucket,window_seconds) do update set window_start=excluded.window_start,hits=30`, [bucket]);
      response = await guardAbuse(request, "admin", user);
    }
    expect(response?.status).toBe(429);
    expect(Number(response?.headers.get("retry-after"))).toBeLessThanOrEqual(10);
  });
  it("bounds replay of a signed attempt identity while allowing harmless retries", async () => {
    const id = randomUUID(); keys.push(bucketHash("submit:attempt", id));
    for (let i = 0; i < 12; i++) expect(await guardAttempt(id)).toBeUndefined();
    expect((await guardAttempt(id))?.status).toBe(429);
  });
  it("returns real grading 429 after twelve valid deliveries and validates malformed answers before replay budget", async () => {
    vi.stubEnv("VERCEL", "1"); vi.stubEnv("ATTEMPT_SIGNING_SECRET", randomBytes(32).toString("hex"));
    const publicClient = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const session = newAnonymousSession();
    const started = await startAttempt(publicClient, { editionId: "30000000-0000-4000-8000-000000000005", filters: {} }, session);
    keys.push(bucketHash("submit:attempt", started.attemptId), bucketHash("submit:ip", "192.0.2.125"));
    const send = (answers: unknown) => grade(new NextRequest("http://localhost/api/attempts/submit", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": "192.0.2.125", cookie: `${SESSION_COOKIE}=${session}` }, body: JSON.stringify({ envelope: started.envelope, answers }) }));
    for (let i = 0; i < 15; i++) expect((await send([])).status).toBe(400);
    const answers = started.questions.map(q => ({ questionId: q.id, answer: "risposta errata" }));
    let first;
    for (let i = 0; i < 12; i++) {
      const response = await send(answers); expect(response.status).toBe(200);
      const result = await response.json(); first ??= result; expect(result).toEqual(first);
    }
    const denied = await send(answers); expect(denied.status).toBe(429); expect(Number(denied.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await denied.json()).toEqual({ error: "Hai effettuato troppe richieste. Riprova tra poco." });
    expect((await db.query("select id from public.attempts where id=$1", [started.attemptId])).rows).toEqual([]);
  });
  it("fails closed for provider/storage outages without partial application writes or logging payloads", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "invalid");
    const count = (await db.query("select count(*)::int n from public.attempts")).rows[0].n;
    const response = await guardAbuse(new NextRequest("http://localhost"), "submit");
    expect(response?.status).toBe(503); expect(await response!.text()).toContain("Non è stato possibile correggere");
    expect((await db.query("select count(*)::int n from public.attempts")).rows[0].n).toBe(count);
    expect(JSON.stringify(log.mock.calls)).not.toContain("invalid");
  });
});
