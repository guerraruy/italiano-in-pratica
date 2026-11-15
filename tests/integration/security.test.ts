import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { openSecurityFixture } from "../fixtures/security";
import { POST as start } from "@/app/api/attempts/start/route";
import { POST as submit } from "@/app/api/attempts/submit/route";
import { issueAttempt, newAnonymousSession, SESSION_COOKIE } from "@/lib/attempts/envelope";
import { getHistoryDetail } from "@/lib/history/queries";
import { getDraftPreview } from "@/lib/admin/import";
import { saveDraft } from "@/lib/admin/editor";
import { publishDraft } from "@/lib/admin/publication";
import { manageEdition, getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { beginErasure, completeErasure } from "@/lib/privacy/erasure";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
let f: Awaited<ReturnType<typeof openSecurityFixture>>, client: SupabaseClient;
type Actor = { client: SupabaseClient; id?: string; own?: string; admin: boolean; history: boolean };
const actors: Record<string, Actor> = {};
const approvalEvent = randomUUID();
const serviceRpcs = ["account_erasure_state", "begin_account_erasure", "cleanup_abuse_counters", "consume_abuse_limit", "finish_account_erasure", "get_attempt_grading_items", "save_graded_attempt"];
const adminRpcs = ["append_quiz_questions", "create_quiz_correction", "delete_quiz_group", "import_quiz_draft", "list_student_accounts", "manage_quiz_edition", "preview_quiz_group_deletion", "publish_quiz_draft", "rename_quiz_group", "save_category_display", "save_quiz_draft", "transition_student_account"];
const session = newAnonymousSession();
const origin = "http://localhost:3100";
function request(path: string, body?: unknown, method = "POST", requestOrigin = origin) {
  return new NextRequest(origin + path, { method, headers: { origin: requestOrigin, "content-type": "application/json", cookie: `${SESSION_COOKIE}=${session}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
function noPrivate(value: unknown) { for (const marker of f.privateMarkers) expect(JSON.stringify(value)).not.toContain(marker); }
async function login(user: { email: string; password: string }) {
  const c = f.client(); expect((await c.auth.signInWithPassword(user)).error).toBeNull(); return c;
}
async function begin() {
  const r = await start(request("/api/attempts/start", { editionId: f.edition, filters: {} }));
  expect(r.status).toBe(201); expect(r.headers.get("cache-control")).toBe("private, no-store");
  const a = await r.json(); noPrivate(a); return a;
}
function answers(a: Awaited<ReturnType<typeof begin>>) {
  return a.questions.map((q: { id: string; type: string }) => ({ questionId: q.id, answer: q.type === "text-input" ? f.markers.accepted : f.markers.option }));
}
async function deliver(a: Awaited<ReturnType<typeof begin>>, extra = {}) {
  return submit(request("/api/attempts/submit", { envelope: a.envelope, answers: answers(a), ...extra }));
}
const roles = ["anonymous", "unverified", "pending", "rejected", "suspended", "approved", "administrator", "old-suspended", "deleted-token", "other-approved"];
beforeAll(async () => {
  f = await openSecurityFixture();
  actors.anonymous = { client: f.client(), admin: false, history: false };
  for (const name of roles.slice(1)) {
    const admin = name === "administrator";
    const status = ["pending", "rejected", "suspended"].includes(name) ? name : "approved";
    const user = await f.identity(admin ? "admin" : "student", status);
    const c = await login(user), own = await f.saved(user.id);
    actors[name] = { client: c, id: user.id, own, admin, history: ["approved", "other-approved"].includes(name) };
    if (name === "unverified") await f.db.query("update auth.users set email_confirmed_at=null where id=$1", [user.id]);
    if (name === "old-suspended") await f.db.query("update public.profiles set approval_status='suspended' where id=$1", [user.id]);
    if (name === "deleted-token") {
      const token = (await c.auth.getSession()).data.session!.access_token;
      const requestId = await beginErasure(user.id) as string;
      expect(await completeErasure({ userId: user.id, requestId, expires: Math.floor(Date.now() / 1000) + 900 })).toBe(true);
      actors[name].client = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    }
  }
  client = actors.approved.client;
  await f.db.query("insert into public.account_approval_events(id,applicant_id,actor_id,previous_status,new_status) values ($1,$2,$3,'pending','rejected')", [approvalEvent, actors.pending.id, actors.administrator.id]);
}, 30000);
afterAll(async () => { await f?.close(); });

it.each(roles)("security access matrix: %s through real Auth/PostgREST and trusted routes", async name => {
  const actor = actors[name]; client = actor.client;
  for (const [table, column, id] of [["quizzes", "id", f.quiz], ["quiz_editions", "id", f.edition], ["published_revisions", "id", f.revision], ["revision_questions", "revision_id", f.revision]]) {
    const r = await client.from(table).select("*").eq(column, id); expect(r.error).toBeNull(); expect(r.data!.length).toBeGreaterThan(0); noPrivate(r.data);
  }
  for (const table of ["edition_revisions", "revision_answer_keys"]) {
    const r = await client.from(table).select("*").eq(table === "edition_revisions" ? "id" : "revision_id", f.draft);
    if (actor.admin) expect(r.data!.length).toBeGreaterThan(0);
    else { expect(r.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null); expect(r.data ?? []).toEqual([]); noPrivate(r); }
  }
  const p = await client.from("profiles").select("id").eq("id", actor.id ?? randomUUID());
  expect(p.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null);
  expect(p.data ?? []).toHaveLength(actor.history || actor.admin ? 1 : 0);
  const foreignProfile = await client.from("profiles").select("id").eq("id", actors.approved.id!);
  expect(foreignProfile.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null);
  expect(foreignProfile.data ?? []).toHaveLength(name === "approved" || actor.admin ? 1 : 0);
  const privateId = actors.approved.own!;
  for (const [table, column, id] of [["attempts", "id", privateId], ["attempt_answers", "attempt_id", privateId]]) {
    const r = await client.from(table).select("*").eq(column, id);
    expect(r.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null);
    expect(r.data ?? []).toHaveLength(name === "approved" ? 1 : 0);
  }
  for (const [rpc, args] of [["list_my_attempts", {}], ["get_my_progress", {}], ["get_my_attempt", { target_id: privateId }]] as const) {
    const r = await client.rpc(rpc, args);
    if (actor.history) { expect(r.error).toBeNull(); if (rpc === "get_my_attempt" && name !== "approved") expect(r.data).toBeNull(); }
    else expect(r.error?.code).toBe("42501");
  }
  const a = await begin(), graded = await deliver(a);
  expect(graded.status).toBe(200); const result = await graded.json();
  expect(result).toMatchObject({ total: 2, correct: 2, persistence: actor.history ? "saved" : "not-saved" });
  expect(result.items.every((item: { explanation: string }) => item.explanation === f.markers.explanation)).toBe(true);
  expect((await f.db.query("select user_id,revision_id,correct_count from public.attempts where id=$1", [a.attemptId])).rows).toEqual(actor.history ? [{ user_id: actor.id, revision_id: f.revision, correct_count: 2 }] : []);
}, 30000);

it.each(roles.filter(r => r !== "administrator"))("security direct RPC/table attacks: %s", async name => {
  client = actors[name].client;
  const routines = (await f.db.query(`select p.proname,p.proargnames,p.pronargs,p.prorettype='trigger'::regtype as trigger from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname not in ('get_my_account_status','get_my_attempt','list_my_attempts','get_my_progress')`)).rows;
  expect(routines.filter(r => !r.trigger).map(r => r.proname).sort()).toEqual([...serviceRpcs, ...adminRpcs].sort());
  for (const r of routines) {
    // Exact installed signature: null inputs cannot grant an actor or reach work before authorization.
    const args = Object.fromEntries((r.proargnames ?? []).slice(0, r.pronargs).map((n: string) => [n, null]));
    const result = await client.rpc(r.proname, args);
    expect(result.error, r.proname).not.toBeNull();
    if (!r.trigger) expect(result.error?.code, r.proname).toBe("42501");
    noPrivate(result);
  }
  const inserts: Record<string, Record<string, unknown>> = {
    attempts: { id: randomUUID(), user_id: actors.approved.id, edition_id: f.edition, revision_id: f.revision, item_count: 1, correct_count: 1 },
    attempt_answers: { attempt_id: actors.approved.own, revision_id: f.revision, question_id: "choice", position: 1, response: f.markers.option, is_correct: true, option_order: [f.markers.option, "other"] },
    profiles: { id: actors[name].id ?? randomUUID(), role: "admin", approval_status: "approved" },
    account_approval_events: { applicant_id: actors.pending.id, actor_id: actors.administrator.id, previous_status: "pending", new_status: "approved" },
  };
  for (const [table, payload] of Object.entries(inserts)) {
    expect((await client.from(table).insert(payload)).error?.code, table).toBe("42501");
    const target = table === "profiles" ? actors.approved.id! : table === "account_approval_events" ? approvalEvent : actors.approved.own!;
    const deleted = await client.from(table).delete().eq(table === "attempt_answers" ? "attempt_id" : "id", target).select();
    expect(deleted.error?.code, table).toBe("42501");
  }
  expect((await client.from("profiles").update({ role: "admin" }).eq("id", actors[name].id ?? randomUUID())).error?.code).toBe("42501");
  const approval = await client.from("profiles").update({ approval_status: "approved" }).eq("id", actors.approved.id!).select();
  expect(approval.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null); expect(approval.data ?? []).toEqual([]);
  expect((await client.from("attempts").update({ user_id: actors[name].id, correct_count: 2 }).eq("id", actors.approved.own!)).error?.code).toBe("42501");
  expect((await client.from("attempt_answers").update({ is_correct: true }).eq("attempt_id", actors.approved.own!)).error?.code).toBe("42501");
  for (const changed of [await client.from("revision_questions").update({ prompt: "Intrusione" }).eq("revision_id", f.draft).select(), await client.from("revision_answer_keys").delete().eq("revision_id", f.draft).select()]) {
    expect(changed.error?.code ?? null).toBe(name === "anonymous" ? "42501" : null); expect(changed.data ?? []).toEqual([]);
  }
  expect((await f.db.query("select id from public.account_approval_events where id=$1", [approvalEvent])).rowCount).toBe(1);
  expect((await f.db.query("select id from public.profiles where id=$1", [actors.approved.id])).rowCount).toBe(1);
  for (const table of ["abuse_counters", "account_erasure_requests"]) expect((await client.schema("private").from(table).select("*")).error).not.toBeNull();
}, 30000);

it("security installed grants, RLS, view predicates, function paths and migration consistency", async () => {
  const tables = (await f.db.query("select schemaname,tablename,rowsecurity from pg_tables where schemaname in ('public','private')")).rows;
  expect(tables).toHaveLength(25); expect(tables.every(t => t.rowsecurity)).toBe(true);
  const routines = (await f.db.query("select p.proname,p.prosecdef,p.proconfig,pg_get_userbyid(p.proowner) owner,has_function_privilege('anon',p.oid,'execute') anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')")).rows;
  expect(routines).toHaveLength(61); expect(routines.every(r => !r.anon)).toBe(true);
  for (const r of routines.filter(r => r.prosecdef)) { expect(r.owner).toBe("postgres"); expect(r.proconfig).toContain('search_path=""'); }
  const grants = (await f.db.query("select p.proname,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[])", [[...serviceRpcs, ...adminRpcs]])).rows;
  expect(grants).toHaveLength(19);
  for (const g of grants) { expect(g.anon).toBe(false); expect(g.authenticated).toBe(adminRpcs.includes(g.proname)); expect(g.service).toBe(serviceRpcs.includes(g.proname)); }
  const views = (await f.db.query("select viewname,definition from pg_views where schemaname='public'")).rows;
  expect(views).toHaveLength(1); expect(views[0].viewname).toBe("published_revisions");
  for (const field of ["active_revision_id", "visibility", "status"]) expect(views[0].definition).toContain(field);
  expect(views[0].definition).not.toMatch(/import_origin|incremental_imports|edited_by/);
  const { readdirSync } = await import("node:fs");
  expect((await f.db.query("select version from supabase_migrations.schema_migrations order by version")).rows.map(r => r.version)).toEqual(readdirSync("supabase/migrations").filter(p => p.endsWith(".sql")).sort().map(p => p.split("_")[0]));
});

// Every actual administrator HTTP operation, including read-only exports and previews.
async function adminOperations() {
  const handlers = await Promise.all([
    import("../../app/api/admin/quizzes/route"), import("../../app/api/admin/content-export/route"),
    import("../../app/api/admin/students/route"), import("../../app/api/admin/students/[id]/route"),
    import("../../app/api/admin/import/route"), import("../../app/api/admin/drafts/[id]/route"),
    import("../../app/api/admin/drafts/[id]/route"), import("../../app/api/admin/drafts/[id]/publish/route"),
    import("../../app/api/admin/editions/[id]/coverage/route"), import("../../app/api/admin/editions/[id]/deletion/route"),
    import("../../app/api/admin/editions/[id]/deletion/route"), import("../../app/api/admin/editions/[id]/incremental/route"),
    import("../../app/api/admin/editions/[id]/lifecycle/route"), import("../../app/api/admin/editions/[id]/revisions/route"),
    import("../../app/api/admin/revisions/[id]/route"), import("../../app/api/admin/revisions/[id]/correction/route"),
  ]);
  const paths = [
    ["quizzes", "GET"], ["content-export", "GET"], ["students", "GET"], ["students/[id]", "POST"],
    ["import", "POST"], ["drafts/[id]", "GET"], ["drafts/[id]", "PUT"], ["drafts/[id]/publish", "POST"],
    ["editions/[id]/coverage", "GET"], ["editions/[id]/deletion", "GET"], ["editions/[id]/deletion", "POST"],
    ["editions/[id]/incremental", "POST"], ["editions/[id]/lifecycle", "POST"], ["editions/[id]/revisions", "GET"],
    ["revisions/[id]", "GET"], ["revisions/[id]/correction", "POST"],
  ];
  return paths.map(([path, method], i) => ({ path, method, call: (handlers[i] as unknown as Record<string, (r: NextRequest, c: { params: Promise<{ id: string }> }) => Promise<Response>>)[method] }));
}
it.each(roles.filter(r => r !== "administrator"))("security direct administrator handlers: %s", async name => {
  client = actors[name].client;
  for (const op of await adminOperations()) {
    const response = await op.call(request(`/api/admin/${op.path.replace("[id]", f.draft)}`, op.method === "GET" ? undefined : { actor: actors.administrator.id, role: "admin" }, op.method), { params: Promise.resolve({ id: f.draft }) });
    expect([401, 403], op.path).toContain(response.status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    noPrivate(await response.json());
  }
}, 30000);

it("security admin origin and live permission revocation precede all mutation work", async () => {
  const actor = actors.administrator; client = actor.client;
  for (const op of (await adminOperations()).filter(op => op.method !== "GET")) {
    const r = await op.call(request(`/api/admin/${op.path.replace("[id]", f.draft)}`, {}, op.method, "https://evil.example"), { params: Promise.resolve({ id: f.draft }) });
    expect(r.status, op.path).toBe(403); noPrivate(await r.json());
  }
  try {
    await f.db.query("update public.profiles set approval_status='suspended' where id=$1", [actor.id]);
    for (const op of await adminOperations()) {
      const r = await op.call(request(`/api/admin/${op.path.replace("[id]", f.draft)}`, op.method === "GET" ? undefined : {}, op.method), { params: Promise.resolve({ id: f.draft }) });
      expect(r.status, op.path).toBe(403); noPrivate(await r.json());
    }
  } finally { await f.db.query("update public.profiles set approval_status='approved' where id=$1", [actor.id]); }
});

it("security forged grading authority, selection and signatures never persist or reveal corrections", async () => {
  client = actors.approved.client;
  const a = await begin(), valid = { envelope: a.envelope, answers: answers(a) };
  const [payload, signature] = a.envelope.split(".");
  const context = JSON.parse(Buffer.from(payload, "base64url").toString());
  const attacks = [
    ...[{ score: 100 }, { correct: true }, { userId: actors["other-approved"].id }, { userId: actors.administrator.id }, { editionId: randomUUID() }, { revisionId: f.draft }, { answerKey: f.markers.accepted }, { extra: true }].map(extra => ({ ...valid, ...extra })),
    { ...valid, answers: valid.answers.map((a: object) => ({ ...a, correct: true })) },
    { ...valid, answers: [valid.answers[0], valid.answers[0]] },
    { ...valid, answers: valid.answers.slice(1) },
    { ...valid, answers: valid.answers.map((a: object) => ({ ...a, questionId: "foreign" })) },
    { ...valid, answers: [...valid.answers, { questionId: "foreign", answer: "intrusione" }] },
    ...[{ editionId: randomUUID() }, { revisionId: f.draft }, { learnerId: actors.administrator.id }].map(change => ({ ...valid, envelope: Buffer.from(JSON.stringify({ ...context, ...change })).toString("base64url") + "." + signature })),
    { ...valid, envelope: issueAttempt(f.edition, f.revision, {}, a.questions, session, Math.floor(Date.now() / 1000) - 7200, actors.approved.id).envelope },
  ];
  for (const body of attacks) {
    const r = await submit(request("/api/attempts/submit", body)); expect(r.status).toBe(400);
    const response = await r.json(); noPrivate(response); expect(response).not.toHaveProperty("items");
  }
  expect((await f.db.query("select id from public.attempts where id=$1", [a.attemptId])).rows).toEqual([]);
  for (const name of ["other-approved", "administrator"]) {
    client = actors[name].client;
    expect(await (await deliver(a)).json()).toMatchObject({ correct: 2, persistence: "ineligible" });
    expect((await f.db.query("select id from public.attempts where id=$1", [a.attemptId])).rows).toEqual([]);
  }
  client = actors.approved.client;
  expect((await (await deliver(a)).json()).persistence).toBe("saved");
  const stored = (await f.db.query("select * from public.attempts where id=$1", [a.attemptId])).rows;
  expect((await (await deliver(a)).json()).persistence).toBe("saved");
  expect((await f.db.query("select * from public.attempts where id=$1", [a.attemptId])).rows).toEqual(stored);
});

it("security saved A and in-flight A survive actual B publication, copy, withdrawal and archive", async () => {
  client = actors.approved.client;
  const completed = await begin(), inFlight = await begin();
  expect((await (await deliver(completed)).json()).persistence).toBe("saved");
  const old = await getHistoryDetail(completed.attemptId);
  expect(old).not.toBeNull(); expect(old!.result).toMatchObject({ correct: 2, total: 2 });
  const storedA = async () => ({ attempt: (await f.db.query("select * from public.attempts where id=$1", [completed.attemptId])).rows, answers: (await f.db.query("select * from public.attempt_answers where attempt_id=$1 order by position", [completed.attemptId])).rows });
  const originalRows = await storedA();
  expect(originalRows.attempt[0]).toMatchObject({ revision_id: f.revision, correct_count: 2 });
  expect(originalRows.answers).toHaveLength(2);
  client = actors.administrator.client;
  const preview = await getDraftPreview(f.draft);
  preview.data.questions = preview.data.questions.map(q => q.type === "text-input" ? { ...q, prompt: "Domanda corretta.", acceptedAnswers: ["nuova"] } : { ...q, correctOptionId: "other" });
  expect((await saveDraft(f.draft, preview.version, JSON.stringify(preview.data))).success).toBe(true);
  const ready = await getDraftPreview(f.draft);
  expect((await publishDraft(f.draft, { version: ready.version, activeRevisionId: ready.activeRevisionId })).success).toBe(true);
  let group = await getEditionMetadata(f.edition);
  const copy = await manageEdition(f.edition, { operation: "copy", number: 2, title: "Copia indipendente", version: group.updated_at, activeRevisionId: f.draft });
  const copied = copy.id;
  await f.db.query("update public.revision_answer_keys set accepted_answers=$2 where revision_id=$1 and question_id='typed'", [copied, ["solo-copia"]]);
  expect((await f.db.query("select accepted_answers from public.revision_answer_keys where revision_id=$1 and question_id='typed'", [f.draft])).rows[0].accepted_answers).toEqual(["nuova"]);
  client = actors.approved.client;
  const fresh = await begin(); expect(fresh.revisionId).toBe(f.draft);
  expect(await (await deliver(fresh)).json()).toMatchObject({ correct: 0, persistence: "saved" });
  expect(await (await deliver(inFlight)).json()).toMatchObject({ correct: 2, persistence: "saved" });
  for (const [a, rev, score] of [[fresh, f.draft, 0], [inFlight, f.revision, 2]] as const) expect((await f.db.query("select revision_id,correct_count from public.attempts where id=$1", [a.attemptId])).rows).toEqual([{ revision_id: rev, correct_count: score }]);
  expect(await getHistoryDetail(completed.attemptId)).toEqual(old);
  expect(await storedA()).toEqual(originalRows);
  for (const operation of ["unpublish", "archive"]) {
    client = actors.administrator.client; group = await getEditionMetadata(f.edition);
    await manageEdition(f.edition, { operation, version: group.updated_at, activeRevisionId: f.draft });
    client = actors.approved.client;
    expect(await getHistoryDetail(completed.attemptId)).toEqual(old);
    expect(await storedA()).toEqual(originalRows);
    expect((await (await deliver(inFlight)).json()).correct).toBe(2);
    expect((await start(request("/api/attempts/start", { editionId: f.edition, filters: {} }))).status).toBe(404);
  }
}, 30000);
