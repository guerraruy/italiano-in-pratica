import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openHistoryFixture } from "@/tests/fixtures/history";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { POST } from "@/app/api/account/erase/route";
import { beginErasure, completeErasure } from "@/lib/privacy/erasure";
import { ERASURE_COOKIE, readReceipt, issueReceipt } from "@/lib/privacy/receipt";
import { createGradingClient } from "@/lib/supabase/grading";
let f: Awaited<ReturnType<typeof openHistoryFixture>>, client: SupabaseClient;
type User = Awaited<ReturnType<typeof f.identity>>;
const request = (body: unknown, receipt?: string, origin = "http://localhost") => new NextRequest("http://localhost/api/account/erase", { method: "POST", headers: { origin, "content-type": "application/json", ...(receipt ? { cookie: `${ERASURE_COOKIE}=${receipt}` } : {}) }, body: JSON.stringify(body) });
const input = (password: string) => ({ action: "prepare", password, confirmation: "ELIMINA" });
async function login(user: User) { client = f.client(); expect((await client.auth.signInWithPassword(user)).error).toBeNull(); }
async function prepare(user: User) {
  await login(user);
  const result = await POST(request(input(user.password)));
  expect(result.status).toBe(200); expect(await result.json()).toEqual({ prepared: true });
  return result.cookies.get(ERASURE_COOKIE)!.value;
}
async function count(table: string, column: string, id: string) { return (await f.db.query(`select count(*)::int n from ${table} where ${column}=$1`, [id])).rows[0].n; }
beforeAll(async () => { f = await openHistoryFixture(); client = f.client(); });
afterAll(async () => { await f?.close(); });
describe("privacy-erasure real Auth, RPC and database", () => {
  it.each(["pending", "approved", "rejected", "suspended"])("erases %s without collateral deletion and denies old tokens", async status => {
    const user = await f.identity("student", status), other = await f.identity("student"), admin = await f.identity();
    const saved = await f.saved(user.id), otherSaved = await f.saved(other.id);
    const eventId = randomUUID(), unrelatedEvent = randomUUID();
    await f.db.query("insert into public.account_approval_events(id,applicant_id,actor_id,previous_status,new_status) values ($1,$2,$3,'pending','approved'),($4,$5,$3,'pending','approved')", [eventId, user.id, admin.id, unrelatedEvent, other.id]);
    const contentBefore = (await f.db.query("select md5(string_agg(to_jsonb(r)::text,'' order by r.id)) hash from public.edition_revisions r")).rows[0].hash;
    await login(user);
    const session = (await client.auth.getSession()).data.session!;
    const result = await POST(request(input(user.password)));
    expect(result.status).toBe(200);
    const receipt = result.cookies.get(ERASURE_COOKIE)!.value;
    // Erasure does not falsify approval status. Test the actual protected-data
    // boundary, whose live SQL eligibility also checks the pending request.
    expect((await client.rpc("get_my_progress")).error?.code).toBe("42501");
    expect((await client.rpc("list_my_attempts")).error?.code).toBe("42501");
    expect((await client.from("attempts").select("id")).data).toEqual([]);
    const done = await POST(request({ action: "complete", confirmation: "ELIMINA" }, receipt));
    expect(done.status).toBe(200); expect(await done.json()).toEqual({ ok: true });
    for (const [table, column, id] of [["auth.users", "id", user.id], ["public.profiles", "id", user.id], ["public.attempts", "user_id", user.id], ["public.attempt_answers", "attempt_id", saved], ["public.account_approval_events", "id", eventId], ["auth.identities", "user_id", user.id], ["auth.sessions", "user_id", user.id], ["auth.refresh_tokens", "user_id", user.id], ["private.account_erasure_requests", "user_id", user.id]]) expect(await count(table, column, id)).toBe(0);
    expect(await count("public.attempts", "id", otherSaved)).toBe(1); expect(await count("public.account_approval_events", "id", unrelatedEvent)).toBe(1); expect(await count("auth.users", "id", admin.id)).toBe(1);
    expect((await f.db.query("select md5(string_agg(to_jsonb(r)::text,'' order by r.id)) hash from public.edition_revisions r")).rows[0].hash).toBe(contentBefore);
    const stale = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } });
    expect((await stale.from("attempts").select("id")).data).toEqual([]);
    expect((await stale.rpc("get_my_progress")).error?.code).toBe("42501");
    expect((await stale.rpc("get_my_attempt", { target_id: saved })).error?.code).toBe("42501");
    expect((await stale.auth.refreshSession({ refresh_token: session.refresh_token })).error).not.toBeNull();
    expect((await f.client().from("quizzes").select("id")).data!.length).toBeGreaterThan(0);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, receipt))).status).toBe(200);
  });
  it("rejects anonymous, expired, administrator, forged IDs/actor/role and missing confirmation", async () => {
    client = f.client(); expect((await POST(request(input("anything")))).status).toBe(401);
    const admin = await f.identity(); await login(admin);
    expect((await POST(request(input(admin.password)))).status).toBe(403);
    const user = await f.identity("student"); await login(user);
    for (const body of [{ ...input(user.password), target: admin.id }, { ...input(user.password), actor: admin.id }, { ...input(user.password), role: "admin" }, { ...input(user.password), confirmation: "" }]) expect((await POST(request(body))).status).toBe(400);
    expect((await POST(request(input("incorrect-password")))).status).toBe(401);
    expect((await POST(request(input(user.password), undefined, "https://evil.example"))).status).toBe(403);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }))).status).toBe(401);
    await client.auth.signOut();
    expect((await POST(request(input(user.password)))).status).toBe(401);
    expect(await count("auth.users", "id", admin.id)).toBe(1); expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(0);
  });
  it("rejects direct privileged RPCs, private-table access and cross-user recovery", async () => {
    const user = await f.identity("student"), other = await f.identity("student"), admin = await f.identity();
    expect((await createGradingClient().rpc("begin_account_erasure", { target: admin.id })).error?.code).toBe("42501");
    const token = await prepare(user);
    for (const c of [f.client(), client]) {
      expect((await c.rpc("begin_account_erasure", { target: other.id })).error?.code).toBe("42501");
      for (const rpc of ["account_erasure_state", "finish_account_erasure"]) expect((await c.rpc(rpc, { target: user.id, request_id: readReceipt(token)!.requestId })).error?.code).toBe("42501");
      expect((await c.schema("private").from("account_erasure_requests").select("*")).error).not.toBeNull();
    }
    await login(other);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(403);
    expect(await count("auth.users", "id", user.id)).toBe(1); expect(await count("auth.users", "id", other.id)).toBe(1);
    await login(user); expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
  });
  it("freezes approval/role updates and rejects saved-attempt RPC after pending erasure", async () => {
    const user = await f.identity("student"); const token = await prepare(user);
    await expect(f.db.query("update public.profiles set role='admin' where id=$1", [user.id])).rejects.toMatchObject({ code: "42501" });
    await expect(f.db.query("update public.profiles set approval_status='suspended' where id=$1", [user.id])).rejects.toMatchObject({ code: "42501" });
    const saved = await createGradingClient().rpc("save_graded_attempt", { learner_id: user.id, attempt_id: randomUUID(), pinned_edition: f.edition, pinned_revision: f.revision, selected_filters: {}, started_seconds: Math.floor(Date.now()/1000)-1, total_items: 2, correct_items: 0, graded_items: [] });
    expect(saved.error?.code).toBe("42501");
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
  });
  it("rejects former administrator attribution rather than editing immutable content", async () => {
    const user = await f.identity("student"), applicant = await f.identity("student");
    const id = randomUUID(); await f.db.query("insert into public.account_approval_events(id,applicant_id,actor_id,previous_status,new_status) values ($1,$2,$3,'pending','rejected')", [id, applicant.id, user.id]);
    await login(user); expect((await POST(request(input(user.password)))).status).toBe(503);
    expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(0); expect(await count("public.account_approval_events", "id", id)).toBe(1);
    // Owned synthetic event only; unrelated everyday records are never involved.
    await f.db.query("delete from public.account_approval_events where id=$1", [id]);
  });
  it("rolls back Auth/profile/history on database deletion failure and recovers exact request", async () => {
    const user = await f.identity("student"); const saved = await f.saved(user.id); const token = await prepare(user);
    await f.db.query(`create function public.test_erasure_failure() returns trigger language plpgsql as $$ begin if OLD.id='${user.id}'::uuid then raise exception 'synthetic erasure failure'; end if; return OLD; end $$`);
    await f.db.query("create trigger test_erasure_failure before delete on public.profiles for each row execute function public.test_erasure_failure()");
    try {
      const failed = await POST(request({ action: "complete", confirmation: "ELIMINA" }, token));
      expect(failed.status).toBe(503); expect(await failed.text()).not.toContain("synthetic erasure failure");
      expect(await count("auth.users", "id", user.id)).toBe(1); expect(await count("public.attempts", "id", saved)).toBe(1); expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(1);
    } finally { await f.db.query("drop trigger test_erasure_failure on public.profiles"); await f.db.query("drop function public.test_erasure_failure()"); }
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
    expect(await count("public.attempt_answers", "attempt_id", saved)).toBe(0);
  });
  it("recovers an Auth success before verification/acknowledgment and never confuses another identity", async () => {
    const user = await f.identity("student"), other = await f.identity("student"); const token = await prepare(user); const receipt = readReceipt(token)!;
    expect((await createGradingClient().auth.admin.deleteUser(user.id, false)).error).toBeNull();
    expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(1);
    expect((await createGradingClient().rpc("account_erasure_state", { target: user.id, request_id: receipt.requestId })).data).toBe("verify");
    expect(await completeErasure(receipt)).toBe(true); expect(await completeErasure(receipt)).toBe(true);
    expect(await count("auth.users", "id", other.id)).toBe(1);
  });
  it.each([false, true])("operator recovery survives receipt loss/expiration, Auth already deleted: %s", async authDeleted => {
    const user = await f.identity("student"); const saved = await f.saved(user.id);
    const token = await prepare(user); const receipt = readReceipt(token)!;
    // Disposable operational state only. Neither the row nor its authorization
    // expires with the browser receipt; no unattended retention purge exists.
    await f.db.query("update private.account_erasure_requests set requested_at=now()-interval '1 hour' where user_id=$1", [user.id]);
    if (authDeleted) expect((await createGradingClient().auth.admin.deleteUser(user.id, false)).error?.code ?? null).toBeNull();
    client = f.client();
    const expired = issueReceipt(user.id, receipt.requestId, Math.floor(Date.now()/1000)-901);
    for (const cookie of [undefined, expired]) expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, cookie))).status).toBe(401);
    expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(1);
    // Authorized operator starts from durable rows, without a session, cookie or
    // any relaxed public endpoint. UUIDs are never recovered from a client body.
    const row = (await f.db.query("select user_id,id from private.account_erasure_requests where id=$1", [receipt.requestId])).rows[0];
    const operator = createGradingClient(), args = { target: row.user_id, request_id: row.id };
    expect((await operator.rpc("account_erasure_state", args)).data).toBe(authDeleted ? "verify" : "pending");
    if (!authDeleted) expect((await operator.auth.admin.deleteUser(row.user_id, false)).error?.code ?? null).toBeNull();
    expect((await operator.rpc("finish_account_erasure", args)).data).toBe(true);
    expect(await count("auth.users", "id", user.id)).toBe(0); expect(await count("public.profiles", "id", user.id)).toBe(0);
    expect(await count("public.attempt_answers", "attempt_id", saved)).toBe(0); expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(0);
  });
  it("preserves pending authorization and data after lost preparation receipt; reauthentication reuses the same request", async () => {
    const user = await f.identity("student"); const token = await prepare(user); const requestId = readReceipt(token)!.requestId;
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }))).status).toBe(401);
    const renewed = await prepare(user);
    expect(readReceipt(renewed)?.requestId).toBe(requestId);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, renewed))).status).toBe(200);
  });
  it("serializes concurrent preparation/deletion and waits for an in-flight profile lock", async () => {
    const user = await f.identity("student"), db2 = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await db2.connect();
    try {
      await db2.query("begin");
      const saved = randomUUID();
      const graded = [{ questionId: "choice", answer: "b", correct: false, optionOrder: ["b", "a"] }, { questionId: "typed", answer: "È", correct: true, optionOrder: null }];
      // Hold the actual authoritative saved-attempt transaction open, including
      // its profile/Auth locks. Erasure must wait for this write, then remove it.
      await db2.query("select public.save_graded_attempt($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9::jsonb)",
        [user.id, saved, f.edition, f.revision, "{}", Math.floor(Date.now()/1000)-10, 2, 1, JSON.stringify(graded)]);
      let settled = false; const pending = beginErasure(user.id).then(id => { settled = true; return id as string; });
      await new Promise(resolve => setTimeout(resolve, 100)); expect(settled).toBe(false);
      await db2.query("commit"); const requestId = await pending;
      expect(await beginErasure(user.id)).toBe(requestId);
      const results = await Promise.all([completeErasure({ userId: user.id, requestId, expires: 0 }), completeErasure({ userId: user.id, requestId, expires: 0 })]);
      expect(results).toEqual([true, true]); expect(await count("public.attempt_answers", "attempt_id", saved)).toBe(0); expect(await count("private.account_erasure_requests", "user_id", user.id)).toBe(0);
    } finally { await db2.query("rollback"); await db2.end(); }
  });
  it("rejects altered/expired recovery receipts without deleting the account", async () => {
    const user = await f.identity("student"), token = await prepare(user), receipt = readReceipt(token)!;
    for (const value of [token + "x", issueReceipt(user.id, receipt.requestId, Math.floor(Date.now()/1000)-901)]) expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, value))).status).toBe(401);
    expect(await count("auth.users", "id", user.id)).toBe(1);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
  });
  it("documents provider audit residuals without unsupported Auth-table mutation", async () => {
    const user = await f.identity("student"), token = await prepare(user);
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
    const audit = (await f.db.query("select count(*)::int n from auth.audit_log_entries where payload::text like $1", [`%${user.id}%`])).rows[0].n;
    expect(audit).toBeGreaterThan(0); // Actual supported API retains provider audit.
    expect(await count("auth.users", "id", user.id)).toBe(0);
  });
  it("keeps PKCE flow state provider-managed and reports the actual residual", async () => {
    const email = `erasure-pkce-${randomUUID()}@example.invalid`, password = randomUUID();
    const pkce = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false, flowType: "pkce" } });
    const registered = await pkce.auth.signUp({ email, password });
    expect(registered.error?.code ?? null).toBeNull(); const id = registered.data.user!.id; f.trackIdentity(id);
    expect((await createGradingClient().auth.admin.updateUserById(id, { email_confirm: true })).error?.code ?? null).toBeNull();
    const before = await count("auth.flow_state", "user_id", id); expect(before).toBeGreaterThan(0);
    const code = (await f.db.query("select auth_code from auth.flow_state where user_id=$1", [id])).rows[0].auth_code;
    const token = await prepare({ id, email, password });
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, token))).status).toBe(200);
    expect(await count("auth.flow_state", "user_id", id)).toBe(before);
    expect(await count("auth.users", "id", id)).toBe(0);
    // Retained provider state is not an identity and cannot mint a new session.
    // The synthetic code stays in memory; never output it or mutate Auth internals.
    const exchange = await pkce.auth.exchangeCodeForSession(code);
    expect(exchange.error === null).toBe(false); expect(exchange.data.session).toBeNull();
    expect(await count("auth.users", "id", id)).toBe(0); expect(await count("public.profiles", "id", id)).toBe(0);
  });
  it("keeps recovery RPCs bounded, postgres-owned and unavailable to browser roles", async () => {
    const routines = (await f.db.query(`select p.proname,pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,
      has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') student,
      has_function_privilege('service_role',p.oid,'execute') service from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('begin_account_erasure','account_erasure_state','finish_account_erasure')`)).rows;
    expect(routines).toHaveLength(3);
    for (const row of routines) {
      expect(row.owner).toBe("postgres"); expect(row.prosecdef).toBe(true); expect(row.anon).toBe(false); expect(row.student).toBe(false); expect(row.service).toBe(true);
      expect(row.proconfig).toContain('search_path=""'); expect(row.proconfig).toContain('statement_timeout=15s');
    }
    expect((await f.db.query("select relrowsecurity from pg_class where oid='private.account_erasure_requests'::regclass")).rows[0].relrowsecurity).toBe(true);
  });
});
