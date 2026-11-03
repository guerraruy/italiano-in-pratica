import { Client } from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { GET } from "@/app/api/admin/students/route";
import { POST } from "@/app/api/admin/students/[id]/route";
import { getCurrentAccount, requireApprovedLearner } from "@/lib/auth/authorization";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: ReturnType<Awaited<ReturnType<typeof openAdminAuthFixture>>["client"]>;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
let admin: { id: string; email: string; password: string };
let admin2: typeof admin;
const listing = (query = "") => GET(new NextRequest(`http://localhost:3100/api/admin/students${query}`));
async function signIn(identity: typeof admin) { const c = fixture.client(); expect((await c.auth.signInWithPassword(identity)).error).toBeNull(); return c; }
async function state(id: string) { return (await fixture.db.query("select approval_status,to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as updated_at from public.profiles where id=$1", [id])).rows[0]; }
async function input(id: string, status: string) { const row = await state(id); return { expectedStatus: row.approval_status, version: row.updated_at.replace(" ", "T"), status }; }
async function mutate(id: string, body: unknown, origin = "http://localhost:3100") {
  return POST(new NextRequest(`http://localhost:3100/api/admin/students/${id}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
}
async function events(id: string) { return (await fixture.db.query("select * from public.account_approval_events where applicant_id=$1 order by created_at", [id])).rows; }
async function rpc(c: typeof client, id: string, body: Awaited<ReturnType<typeof input>>) {
  return c.rpc("transition_student_account", { student_id: id, expected_status: body.expectedStatus, expected_version: body.version, desired_status: body.status });
}
beforeAll(async () => {
  fixture = await openAdminAuthFixture(); admin = await fixture.identity(); admin2 = await fixture.identity(); client = fixture.client();
});
afterAll(async () => { if (fixture) { await fixture.db.query("delete from public.account_approval_events where actor_id=any($1::uuid[])", [[admin.id, admin2.id]]); await fixture.close(); } });
it("denies anonymous listing, mutations, email projection and audit", async () => {
  client = fixture.client(); expect((await listing()).status).toBe(401);
  expect((await mutate(admin.id, {})).status).toBe(401);
  expect((await client.rpc("list_student_accounts", { filter_status: "pending" })).error).not.toBeNull();
  expect((await client.from("account_approval_events").select("id")).error).not.toBeNull();
});
it.each(["pending", "approved", "rejected", "suspended"])("denies %s students despite forged metadata; status and role writes remain restricted", async status => {
  const user = await fixture.identity("student", status); client = await signIn(user);
  expect((await listing()).status).toBe(403); expect((await mutate(user.id, await input(user.id, "approved"))).status).toBe(403);
  expect((await client.rpc("list_student_accounts", { filter_status: "pending" })).error?.code).toBe("42501");
  expect((await rpc(client, user.id, await input(user.id, "approved"))).error?.code).toBe("42501");
  expect((await client.from("account_approval_events").select("id")).data).toEqual([]);
  expect((await client.from("account_approval_events").update({ actor_id: user.id }).eq("actor_id", admin.id)).error?.code).toBe("42501");
  expect((await client.from("account_approval_events").delete().eq("actor_id", admin.id)).error?.code).toBe("42501");
  expect((await client.from("profiles").update({ role: "admin" }).eq("id", user.id)).error).not.toBeNull();
  expect((await client.from("profiles").update({ approval_status: "approved" }).eq("id", user.id).select("id")).data).toEqual([]);
  expect(await events(user.id)).toEqual([]);
});
it("rejects nonapproved and verification-revoked administrators using live trusted values", async () => {
  for (const status of ["pending", "rejected", "suspended"]) {
    const user = await fixture.identity("admin", status); client = await signIn(user);
    expect((await listing()).status).toBe(403);
    expect((await client.rpc("list_student_accounts", { filter_status: "pending" })).error?.code).toBe("42501");
  }
  client = await signIn(admin2);
  try {
    await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin2.id]);
    expect((await listing()).status).toBe(403);
    expect((await rpc(client, admin.id, await input(admin.id, "suspended"))).error?.code).toBe("42501");
  } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin2.id]); }
});
it("lists bounded minimal verified/unverified projections, stable cursor pages and empty queue", async () => {
  client = await signIn(admin);
  const ids: string[] = [];
  for (let i = 0; i < 22; i++) ids.push((await fixture.identity("student", "pending", i !== 0)).id);
  const result = await listing(); expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("private, no-store");
  const first = await result.json(); expect(first.students).toHaveLength(20); expect(first.next).toBe(first.students[19].id);
  expect(Object.keys(first.students[0]).sort()).toEqual(["id", "email", "approval_status", "email_verified", "created_at", "updated_at"].sort());
  const second = await (await listing(`?status=pending&after=${first.next}`)).json();
  expect(second.students.every((s: { id: string }) => s.id > first.next)).toBe(true);
  const expectedIds = (await fixture.db.query("select id from public.profiles where role='student' and approval_status='pending' order by id")).rows.map(row => row.id);
  expect([...first.students, ...second.students].map(s => s.id)).toEqual(expectedIds);
  expect(second.next).toBeNull();
  expect([...first.students, ...second.students].find(s => s.id === ids[0]).email_verified).toBe(false);
  expect([...first.students, ...second.students].some(s => s.id === admin.id)).toBe(false);
  expect((await listing("?status=unknown")).status).toBe(400);
  expect((await listing("?status=pending&status=approved")).status).toBe(400);
  expect((await listing("?actorId=forged")).status).toBe(400);
  const empty = await listing("?status=pending&after=ffffffff-ffff-4fff-bfff-ffffffffffff");
  expect((await empty.json()).students).toEqual([]);
}, 20000);
it("approves a verified pending student atomically with trusted actor and no duplicate event", async () => {
  client = await signIn(admin); const user = await fixture.identity("student", "pending"); const body = await input(user.id, "approved");
  expect((await mutate(user.id, { ...body, actorId: admin2.id })).status).toBe(400);
  expect((await mutate(user.id, { ...body, role: "admin" })).status).toBe(400);
  expect((await mutate(user.id, { ...body, studentId: admin2.id })).status).toBe(400);
  expect((await mutate(user.id, body, "https://evil.example")).status).toBe(403);
  expect(await events(user.id)).toEqual([]);
  expect((await mutate(user.id, body)).status).toBe(200);
  expect((await state(user.id)).approval_status).toBe("approved");
  const audit = await events(user.id); expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ applicant_id: user.id, actor_id: admin.id, previous_status: "pending", new_status: "approved" });
  expect(audit[0].created_at).toBeInstanceOf(Date);
  expect((await mutate(user.id, body)).status).toBe(409);
  expect((await mutate(user.id, await input(user.id, "approved"))).status).toBe(409);
  expect(await events(user.id)).toHaveLength(1);
});
it("never approves unverified pending or suspended students through RPC or direct update", async () => {
  client = await signIn(admin);
  for (const status of ["pending", "suspended"]) {
    const user = await fixture.identity("student", status);
    await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [user.id]);
    const body = await input(user.id, "approved");
    expect((await mutate(user.id, { ...body, email_verified: true })).status).toBe(400);
    expect((await mutate(user.id, { ...body, email_confirmed_at: new Date().toISOString() })).status).toBe(400);
    expect((await mutate(user.id, body)).status).toBe(409);
    expect((await client.from("profiles").update({ approval_status: "approved" }).eq("id", user.id)).error?.code).toBe("23514");
    expect((await state(user.id)).approval_status).toBe(status); expect(await events(user.id)).toEqual([]);
  }
});
it("rejects pending once, preserves Auth and educational rows and refuses rejected reactivation", async () => {
  client = await signIn(admin); const user = await fixture.identity("student", "pending"); const body = await input(user.id, "rejected");
  expect((await mutate(user.id, body)).status).toBe(200); expect((await mutate(user.id, body)).status).toBe(409);
  expect((await mutate(user.id, await input(user.id, "approved"))).status).toBe(409);
  expect((await fixture.db.query("select id from auth.users where id=$1", [user.id])).rowCount).toBe(1);
  expect(await events(user.id)).toHaveLength(1); expect((await events(user.id))[0]).toMatchObject({ previous_status: "pending", new_status: "rejected" });
});
it("suspends an existing session, denies protected guard/RLS immediately and reactivates explicitly", async () => {
  const user = await fixture.identity("student", "approved"); const learner = await signIn(user);
  const saved = (await fixture.db.query("insert into public.attempts(user_id,edition_id,revision_id,item_count,correct_count) values ($1,'30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',1,1) returning id", [user.id])).rows[0].id;
  await fixture.db.query("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values ($1,'40000000-0000-4000-8000-000000000001','andare-1',0,'vado',true)", [saved]);
  const storedBefore = (await fixture.db.query("select to_jsonb(a) as row from public.attempts a where id=$1 union all select to_jsonb(b) from public.attempt_answers b where attempt_id=$1", [saved])).rows;
  client = learner; await expect(requireApprovedLearner()).resolves.toMatchObject({ user: { id: user.id } });
  expect((await learner.from("profiles").select("id")).data).toHaveLength(1);
  client = await signIn(admin); expect((await mutate(user.id, await input(user.id, "suspended"))).status).toBe(200);
  client = learner; expect((await learner.auth.getUser()).data.user?.id).toBe(user.id);
  expect((await getCurrentAccount())?.status.approval_status).toBe("suspended");
  await expect(requireApprovedLearner()).rejects.toMatchObject({ status: 403 });
  for (const table of ["profiles", "attempts", "attempt_answers"]) expect((await learner.from(table).select("*")).data).toEqual([]);
  expect((await learner.from("quiz_editions").select("id").limit(1)).data).toHaveLength(1);
  client = await signIn(admin); expect((await mutate(user.id, await input(user.id, "approved"))).status).toBe(200);
  client = learner; await expect(requireApprovedLearner()).resolves.toMatchObject({ user: { id: user.id } });
  expect((await fixture.db.query("select to_jsonb(a) as row from public.attempts a where id=$1 union all select to_jsonb(b) from public.attempt_answers b where attempt_id=$1", [saved])).rows).toEqual(storedBefore);
  expect((await events(user.id)).map(e => [e.previous_status, e.new_status])).toEqual([["approved", "suspended"], ["suspended", "approved"]]);
});
it.each([["pending", "suspended"], ["approved", "rejected"], ["suspended", "rejected"], ["rejected", "pending"]])("rejects invalid %s → %s and protected admin targets", async (from, to) => {
  client = await signIn(admin); const user = await fixture.identity("student", from);
  const result = await rpc(client, user.id, await input(user.id, to)); expect(result.error?.code).toBe("23514");
  expect((await client.from("profiles").update({ approval_status: to }).eq("id", user.id)).error?.code).toBe("23514");
  expect((await state(user.id)).approval_status).toBe(from); expect(await events(user.id)).toEqual([]);
  expect((await mutate(admin2.id, await input(admin2.id, "suspended"))).status).toBe(409);
  expect((await state(admin2.id)).approval_status).toBe("approved");
});
it.each([false, true])("serializes concurrent approvals/conflicts (conflicting=%s) with one audited winner", async conflicting => {
  const user = await fixture.identity("student", "pending");
  const a = await signIn(admin); const b = await signIn(admin2); const body = await input(user.id, "approved");
  const results = await Promise.all([rpc(a, user.id, body), rpc(b, user.id, { ...body, status: conflicting ? "rejected" : "approved" })]);
  expect(results.filter(r => r.error === null)).toHaveLength(1);
  expect(results.find(r => r.error)?.error?.code).toBe("P0002");
  const audit = await events(user.id); expect(audit).toHaveLength(1);
  expect(audit[0].new_status).toBe((await state(user.id)).approval_status);
  expect([admin.id, admin2.id]).toContain(audit[0].actor_id);
});
it("rejects a stale approved page even after suspend/reactivate returns to the same status", async () => {
  client = await signIn(admin); const user = await fixture.identity("student", "approved"); const stale = await input(user.id, "suspended");
  expect((await mutate(user.id, stale)).status).toBe(200);
  expect((await mutate(user.id, await input(user.id, "approved"))).status).toBe(200);
  expect((await mutate(user.id, stale)).status).toBe(409); expect(await events(user.id)).toHaveLength(2);
});
it("rolls back the profile when audit insertion fails late in the transaction", async () => {
  const user = await fixture.identity("student", "pending");
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await db.connect();
  try {
    await db.query("begin");
    await db.query(`create function public.approval_test_failure() returns trigger language plpgsql as $$ begin raise exception 'synthetic audit failure' using errcode='23514'; end $$`);
    await db.query("create trigger approval_test_failure before insert on public.account_approval_events for each row execute function public.approval_test_failure()");
    await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" })]);
    await db.query("set local role authenticated"); await db.query("savepoint mutation");
    const body = await input(user.id, "approved");
    await expect(db.query("select public.transition_student_account($1,$2,$3,$4)", [user.id, body.expectedStatus, body.version, body.status])).rejects.toMatchObject({ code: "23514" });
    await db.query("rollback to savepoint mutation");
    expect((await db.query("select approval_status from public.profiles where id=$1", [user.id])).rows[0].approval_status).toBe("pending");
    expect((await db.query("select id from public.account_approval_events where applicant_id=$1", [user.id])).rows).toEqual([]);
  } finally { await db.query("rollback"); await db.end(); }
});
