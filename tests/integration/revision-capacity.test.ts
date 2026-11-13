import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { requireTestEnvironment } from "@/tests/fixtures/test-environment";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { conjugationQuiz } from "@/tests/fixtures/import-schema";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => previewClient }));
import { getDraftPreview, getPublishedRevisionPreview } from "@/lib/admin/import";
let previewClient: SupabaseClient;

requireTestEnvironment();
const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, ssl: false });
const migration = readFileSync("supabase/migrations/20261113000000_revision_capacity.sql", "utf8");
function previous(file: string, name: string) {
  const source = readFileSync(`supabase/migrations/${file}`, "utf8");
  const start = source.indexOf(`function public.${name}(`);
  return `create or replace ${source.slice(start, source.indexOf("\n$$;", start) + 4)}`;
}
const oldAppend = previous("20261101000000_incremental_import.sql", "append_quiz_questions");
const oldSave = previous("20261030000000_flexible_groups.sql", "save_quiz_draft");
const admin = "10000000-0000-4000-8000-000000000001";
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const cap = 2 * 1024 * 1024;
type Document = ReturnType<typeof conjugationQuiz>;
function document(count: number): Document {
  const data = conjugationQuiz(); data.quiz.slug = `capacity-${randomUUID()}`;
  data.questions = Array.from({ length: count }, (_, i) => ({ ...data.questions[i % 6], id: `q-${i}` }));
  return data;
}
function nearLimit(data: Document, target = cap - 2048) {
  const copy = structuredClone(data);
  const extra = target - bytes(copy);
  if (extra < 0) throw new Error("Synthetic document already exceeds target");
  copy.questions.forEach((q, i) => { q.prompt += "a".repeat(Math.floor(extra / copy.questions.length) + (i < extra % copy.questions.length ? 1 : 0)); });
  expect(bytes(copy)).toBe(target);
  return copy;
}
async function asRole(role = "authenticated", id = admin) {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role, sub: id })]);
  if (role === "authenticated") await db.query("set local role authenticated");
  else if (role === "anon") await db.query("set local role anon");
  else if (role === "service_role") await db.query("set local role service_role");
}
async function probe(sql: string, params: unknown[] = []) {
  await db.query("savepoint probe");
  try { await timed(sql === appendSql ? "append probe" : sql === saveSql ? "save probe" : "permission/import probe", () => db.query(sql, params)); return null; }
  catch (error) { return (error as { code: string }).code; }
  finally { await db.query("rollback to savepoint probe"); await db.query("release savepoint probe"); }
}
// Log only fixed operation labels and elapsed time, never documents or identities.
async function timed<T>(label: string, operation: () => PromiseLike<T>): Promise<T> {
  const started = performance.now();
  try { return await operation(); }
  finally {
    const elapsed = performance.now() - started;
    console.info(`[revision-capacity] ${label}: ${Math.round(elapsed)}ms`);
    expect(elapsed, `${label} must remain within the unchanged 60s operation budget`).toBeLessThan(60000);
  }
}
// Bulk owner fixture setup skips API RLS overhead, but keeps all content/category
// guards and constraints active. Real authenticated mutations remain under test.
async function seed(data: Document, connection = db) {
  const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
  await timed("fixture setup", async () => {
    await connection.query("insert into public.quizzes(id,slug,title,description,level,primary_category) values($1,$2,$3,$4,$5,'conjugation')", [quiz,data.quiz.slug,data.quiz.title,data.quiz.description,data.quiz.level]);
    await connection.query("insert into public.quiz_editions(id,quiz_id,number) values($1,$2,$3)", [edition,quiz,data.edition.number]);
    await connection.query("insert into public.edition_revisions(id,edition_id,number,title,settings,filters,import_origin,import_fingerprint) values($1,$2,1,$3,$4,$5,'paste',$6)", [revision,edition,data.edition.title,data.edition.settings,JSON.stringify(data.filters),"a".repeat(64)]);
    const payload = JSON.stringify(data.questions);
    await connection.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      select $1,q->>'id',(n-1)::int,q->>'type',q->>'prompt',q->'metadata' from jsonb_array_elements($2::jsonb) with ordinality items(q,n)`, [revision,payload]);
    await connection.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation)
      select $1,q->>'id',q->>'type',array(select jsonb_array_elements_text(q->'acceptedAnswers')),q->>'explanation' from jsonb_array_elements($2::jsonb) items(q)`, [revision,payload]);
  });
  return revision;
}
async function populated(data: Document) {
  await db.query("reset role");
  const id = await seed(data);
  await asRole();
  return id;
}
async function version(id: string) {
  return (await db.query("select updated_at::text version from public.edition_revisions where id=$1", [id])).rows[0].version as string;
}
async function save(id: string, data: Document, token?: string) {
  const params = [id, token ?? await version(id), JSON.stringify(data)];
  await timed("save", () => db.query("select public.save_quiz_draft($1,$2,$3)", params));
}
async function appendArgs(id: string, base: Document, merged: Document) {
  const { rows: [row] } = await db.query(`select e.id, e.updated_at::text version,e.active_revision_id,r.updated_at::text target_version
    from public.quiz_editions e join public.edition_revisions r on r.edition_id=e.id where r.id=$1`, [id]);
  return [row.id, row.version, row.active_revision_id, id, row.target_version, true, JSON.stringify(base), JSON.stringify(merged), "paste", "b".repeat(64)];
}
const appendSql = "select public.append_quiz_questions($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
const saveSql = "select public.save_quiz_draft($1,$2,$3)";
async function snapshot() {
  await db.query("reset role");
  const tables = (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth','supabase_migrations') order by 1,2")).rows;
  const result = [];
  for (const { schemaname, tablename } of tables) {
    const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
    result.push({ table: `${schemaname}.${tablename}`, ...(await db.query(`select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text),'')) hash from ${quote(schemaname)}.${quote(tablename)} t`)).rows[0] });
  }
  return result;
}
async function security() {
  await db.query("reset role");
  return {
    routines: (await db.query(`select p.oid,p.proowner,p.proacl::text,p.prosecdef,p.proconfig,p.proargnames,p.proargtypes::text,p.prorettype,
      case when p.proname in ('save_quiz_draft','append_quiz_questions') then replace(pg_get_functiondef(p.oid),'and 6000','and 5000') else pg_get_functiondef(p.oid) end definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by p.oid`)).rows,
    relations: (await db.query("select c.oid,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') order by c.oid")).rows,
    policies: (await db.query("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname")).rows,
    triggers: (await db.query("select t.oid,pg_get_triggerdef(t.oid) definition,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') order by t.oid")).rows,
    constraints: (await db.query("select c.oid,pg_get_constraintdef(c.oid) definition,c.convalidated from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in ('public','private') order by c.oid")).rows,
  };
}
beforeAll(async () => {
  await db.connect();
  expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows).toEqual([{ slug: "ripasso-sintetico" }]);
});
afterAll(async () => { await db.end(); });
beforeEach(async () => { await db.query("begin"); await db.query("set local statement_timeout='60s'"); await asRole(); });
afterEach(async () => { await db.query("rollback"); });

it("upgrades populated old functions without any row/security/erasure change and can roll back", async () => {
  await db.query("reset role"); await db.query(oldAppend); await db.query(oldSave);
  await asRole();
  const base = document(4998), id = await populated(base), larger = structuredClone(base);
  larger.questions.push(...document(178).questions.map((q, i) => ({ ...q, id: `added-${i}` })));
  const args = await appendArgs(id, base, larger);
  expect(await probe(appendSql, args)).toBe("P0003");
  expect(await probe(saveSql, [id, await version(id), JSON.stringify(larger)])).toBe("P0003");
  const rows = await snapshot(), permissions = await security();
  await db.query("savepoint upgrade"); await db.query(migration);
  expect(await security()).toEqual(permissions); expect(await snapshot()).toEqual(rows);
  await asRole();
  expect(await probe(appendSql, args)).toBeNull();
  expect(await probe(saveSql, [id, await version(id), JSON.stringify(larger)])).toBeNull();
  await db.query("rollback to savepoint upgrade"); await asRole();
  expect(await probe(appendSql, args)).toBe("P0003");
  expect(await probe(saveSql, [id, await version(id), JSON.stringify(larger)])).toBe("P0003");
  expect(await snapshot()).toEqual(rows);
}, 60000);

it.each([5176, 6000])("appends and saves %i questions near 2 MiB, then publishes while preserving other revisions", async count => {
  const base = nearLimit(document(4998), 1850000), id = await populated(base);
  const merged = structuredClone(base);
  merged.questions.push(...document(count - 4998).questions.map((q, i) => ({ ...q, id: `added-${i}` })));
  const padded = nearLimit(merged);
  // Preserve the prefix exactly: distribute remaining padding to the appended suffix.
  const extra = bytes(padded) - bytes(merged), suffix = merged.questions.slice(4998);
  suffix.forEach((q, i) => { q.prompt += "a".repeat(Math.floor(extra / suffix.length) + (i < extra % suffix.length ? 1 : 0)); });
  const args = await appendArgs(id, base, merged);
  const body = { group_id: args[0], expected_group_version: args[1], expected_active_revision: args[2], target_id: id,
    expected_target_version: args[4], use_draft: true, base_document: base, merged_document: merged, origin: "paste", fingerprint: "b".repeat(64) };
  expect(bytes(body)).toBeGreaterThan(3800000); expect(bytes(merged)).toBeLessThan(cap);
  // jsonb text is deliberately NOT treated as the JS serialization byte count.
  expect(Number((await db.query("select octet_length($1::jsonb::text) size", [JSON.stringify(merged)])).rows[0].size)).toBeGreaterThan(cap);
  const before = await snapshot(); await asRole();
  await timed("append", () => db.query(appendSql, args));
  const token = await version(id);
  await save(id, merged);
  expect(await probe(saveSql, [id, token, JSON.stringify(merged)])).toBe("P0002");
  expect((await db.query("select count(*)::int count from public.revision_questions where revision_id=$1", [id])).rows[0].count).toBe(count);
  expect((await db.query("select count(*)::int count from public.revision_answer_keys where revision_id=$1", [id])).rows[0].count).toBe(count);
  const { rows: [edition] } = await db.query("select edition_id from public.edition_revisions where id=$1", [id]);
  const publication = [id, await version(id), JSON.stringify(merged)];
  await timed("publish", () => db.query("select public.publish_quiz_draft($1,$2,null,$3)", publication));
  expect(await probe(saveSql, [id, await version(id), JSON.stringify(merged)])).toBe("P0002");
  expect((await db.query("select active_revision_id from public.quiz_editions where id=$1", [edition.edition_id])).rows[0].active_revision_id).toBe(id);
  const after = await snapshot();
  for (const table of before.filter(row => !["public.revision_questions", "public.revision_answer_keys", "public.edition_revisions", "public.quiz_editions"].includes(row.table))) {
    expect(after.find(row => row.table === table.table)).toEqual(table);
  }
// Three independently bounded RPCs plus read-only preservation checks.
}, 180000);

it.each(["6001", "duplicate", "late-key", "stale-base"])("rejects %s atomically at capacity", async failure => {
  const base = document(4998), merged = structuredClone(base);
  merged.questions.push(...document(1002).questions.map((q, i) => ({ ...q, id: `added-${i}` })));
  // Start at capacity without spending a second full replacement save on setup.
  await db.query("reset role");
  const target = await seed(merged); await asRole();
  const before = await snapshot(); await asRole();
  const oversized = structuredClone(merged); oversized.questions.push({ ...oversized.questions[0], id: "over-limit" });
  if (failure === "6001") {
    expect(await probe(saveSql, [target, await version(target), JSON.stringify(oversized)])).toBe("P0003");
    expect(await probe(appendSql, await appendArgs(target, merged, oversized))).toBe("P0003");
  }
  const duplicate = structuredClone(merged); duplicate.questions[5999].id = duplicate.questions[0].id;
  if (failure === "duplicate") expect(await probe(saveSql, [target, await version(target), JSON.stringify(duplicate)])).toBe("23505");
  const invalid = structuredClone(merged); Object.assign(invalid.questions[5999], { acceptedAnswers: [] });
  if (failure === "late-key") expect(await probe(saveSql, [target, await version(target), JSON.stringify(invalid)])).toBe("23514");
  const wrongBase = structuredClone(base); wrongBase.questions[0].prompt = "Contenuto obsoleto";
  if (failure === "stale-base") expect(await probe(appendSql, await appendArgs(target, wrongBase, merged))).toBe("P0002");
  expect(await snapshot()).toEqual(before);
}, 60000);

it("accepts an actual incoming 5000-question full import through the unchanged SQL RPC", async () => {
  const data = document(5000);
  const result = await timed("incoming import 5000", () => db.query("select public.import_quiz_draft($1,'new-edition','paste',$2) id", [JSON.stringify(data), "a".repeat(64)]));
  const id = result.rows[0].id;
  expect((await db.query("select count(*)::int count from public.revision_questions where revision_id=$1", [id])).rows[0].count).toBe(5000);
  expect((await db.query("select count(*)::int count from public.revision_answer_keys where revision_id=$1", [id])).rows[0].count).toBe(5000);
}, 60000);

it("keeps full incoming import at 5000 and rejects 5001 without writes", async () => {
  const before = await snapshot(); await asRole();
  expect(await probe("select public.import_quiz_draft($1,'new-edition','paste',$2)", [JSON.stringify(document(5001)), "a".repeat(64)])).toBe("22023");
  expect(await snapshot()).toEqual(before);
});

it("retains RPC ACLs, admin verification/status/erasure checks and private RLS isolation", async () => {
  const base = document(6), id = await populated(base), merged = structuredClone(base);
  merged.questions.push({ ...base.questions[0], id: "added" });
  const args = await appendArgs(id, base, merged), token = await version(id);
  for (const role of ["anon", "service_role"]) {
    await asRole(role);
    expect(await probe(saveSql, [id, token, JSON.stringify(base)])).toBe("42501");
    expect(await probe(appendSql, args)).toBe("42501");
  }
  for (const suffix of [2, 3, 4, 5, 6, 7]) {
    await asRole("authenticated", `10000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`);
    expect(await probe(saveSql, [id, token, JSON.stringify(base)])).toBe("42501");
    expect(await probe(appendSql, args)).toBe("42501");
    expect((await db.query("select * from public.revision_questions where revision_id=$1", [id])).rows).toEqual([]);
    expect((await db.query("select * from public.revision_answer_keys where revision_id=$1", [id])).rows).toEqual([]);
  }
  for (const status of ["pending", "rejected", "suspended"]) {
    await db.query("reset role"); await db.query("select set_config('request.jwt.claims','{}',true)"); await db.query("update public.profiles set approval_status=$1 where id=$2", [status, admin]); await asRole();
    expect(await probe(saveSql, [id, token, JSON.stringify(base)])).toBe("42501");
    expect(await probe(appendSql, args)).toBe("42501");
  }
  await db.query("reset role"); await db.query("select set_config('request.jwt.claims','{}',true)"); await db.query("update public.profiles set approval_status='approved' where id=$1", [admin]);
  await db.query("update auth.users set email_confirmed_at=null where id=$1", [admin]); await asRole();
  expect(await probe(saveSql, [id, token, JSON.stringify(base)])).toBe("42501");
  expect(await probe(appendSql, args)).toBe("42501");
  await db.query("reset role"); await db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin]);
  // Erasure is student-only; do not invent a new admin-erasure restriction.
  await asRole("service_role");
  expect(await probe("select public.begin_account_erasure($1)", [admin])).toBe("42501");
  await db.query("reset role");
  const student = "10000000-0000-4000-8000-000000000002";
  await db.query("insert into private.account_erasure_requests(user_id) values($1)", [student]); await asRole("authenticated", student);
  expect((await db.query("select private.is_approved_learner() eligible")).rows[0].eligible).toBe(false);
  expect(await probe(saveSql, [id, token, JSON.stringify(base)])).toBe("42501");
  expect(await probe(appendSql, args)).toBe("42501");
});

it("uses real PostgREST for published 4560 → correction 5176 → 6000 and preserves the published source", async () => {
  const fixture = await openAdminAuthFixture();
  const identity = await fixture.identity();
  const client = fixture.client(); previewClient = client;
  let id: string | undefined, sourceId: string | undefined;
  const base = nearLimit(document(4560), 1820000);
  try {
    expect((await client.auth.signInWithPassword(identity)).error).toBeNull();
    await fixture.db.query("begin");
    try {
      id = await seed(base, fixture.db); sourceId = id;
      await fixture.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [id]);
      await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=(select edition_id from public.edition_revisions where id=$1)", [id]);
      await fixture.db.query("commit");
    }
    catch (error) { await fixture.db.query("rollback"); throw error; }
    const sourceRows = async () => (await fixture.db.query(`select
      (select to_jsonb(r) from public.edition_revisions r where id=$1) revision,
      (select jsonb_agg(to_jsonb(q) order by q.position) from public.revision_questions q where revision_id=$1) questions,
      (select jsonb_agg(to_jsonb(k) order by k.question_id) from public.revision_answer_keys k where revision_id=$1) keys`, [sourceId])).rows;
    const originalRows = await sourceRows();
    const original = await getPublishedRevisionPreview(sourceId);
    expect(original.data).toEqual(base);
    let current = base;
    for (const count of [5176, 6000]) {
      const preview = count === 5176 ? await getPublishedRevisionPreview(id) : await getDraftPreview(id);
      expect(preview.data).toEqual(current);
      const merged = structuredClone(current);
      const suffix = document(count - current.questions.length).questions.map((q, i) => ({ ...q, prompt: "Coniuga.", acceptedAnswers: ["forma"], id: `http-${count}-${i}` }));
      merged.questions.push(...suffix);
      const padding = (count === 5176 ? 1940000 : cap - 2048) - bytes(merged);
      expect(padding).toBeGreaterThanOrEqual(0);
      suffix.forEach((q, i) => { q.prompt += "a".repeat(Math.floor(padding / suffix.length) + (i < padding % suffix.length ? 1 : 0)); });
      const { rows: [row] } = await fixture.db.query(`select e.id,e.updated_at::text version,e.active_revision_id,r.updated_at::text target_version
        from public.quiz_editions e join public.edition_revisions r on r.edition_id=e.id where r.id=$1`, [id]);
      const args = { group_id: row.id, expected_group_version: row.version, expected_active_revision: row.active_revision_id,
        target_id: id, expected_target_version: row.target_version, use_draft: count !== 5176, base_document: current, merged_document: merged,
        origin: "paste", fingerprint: "b".repeat(64) };
      if (count === 6000) expect(bytes(args)).toBeGreaterThan(3800000);
      expect(bytes(current)).toBeLessThan(cap); expect(bytes(merged)).toBeLessThan(cap);
      const appended = await timed(`HTTP append ${count}`, () => client.rpc("append_quiz_questions", args));
      expect(appended.error).toBeNull();
      if (count === 5176) {
        expect(appended.data).not.toBe(sourceId); id = appended.data as string;
        const correction = (await fixture.db.query("select source_revision_id,status from public.edition_revisions where id=$1", [id])).rows[0];
        expect(correction).toEqual({ source_revision_id: sourceId, status: "draft" });
      } else expect(appended.data).toBe(id);
      expect(await getPublishedRevisionPreview(sourceId)).toEqual(original);
      // Replaying the exact successful HTTP operation must neither duplicate nor overwrite.
      expect((await client.rpc("append_quiz_questions", args)).error?.code).toBe("P0002");
      expect((await getDraftPreview(id)).data).toEqual(merged);
      current = merged;
    }
    const draft = await getDraftPreview(id);
    expect((await timed("HTTP save 6000", () => client.rpc("save_quiz_draft", { revision_id: id, expected_version: draft.version, document: current }))).error).toBeNull();
    const saved = await getDraftPreview(id); expect(saved.data).toEqual(current);
    expect((await timed("HTTP publish 6000", () => client.rpc("publish_quiz_draft", { revision_id: id, expected_version: saved.version, expected_active_revision: sourceId, document: current }))).error).toBeNull();
    expect((await getPublishedRevisionPreview(id)).data).toEqual(current);
    const preserved = await getPublishedRevisionPreview(sourceId);
    expect(preserved.data).toEqual(original.data);
    expect(preserved.version).toBe(original.version);
    expect(await sourceRows()).toEqual(originalRows);
  } finally {
    // Only this committed HTTP fixture is removed; all other cases roll back.
    try {
      await fixture.db.query("begin");
      await fixture.db.query("set local session_replication_role='replica'");
      await fixture.db.query("delete from public.revision_answer_keys where revision_id in(select r.id from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id where q.slug=$1)", [base.quiz.slug]);
      await fixture.db.query("delete from public.revision_questions where revision_id in(select r.id from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id where q.slug=$1)", [base.quiz.slug]);
      await fixture.db.query("delete from public.edition_revisions where edition_id in(select e.id from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where q.slug=$1)", [base.quiz.slug]);
      await fixture.db.query("delete from public.quiz_editions where quiz_id in(select id from public.quizzes where slug=$1)", [base.quiz.slug]);
      await fixture.db.query("delete from public.quizzes where slug=$1", [base.quiz.slug]);
      await fixture.db.query("commit");
    } catch (error) { await fixture.db.query("rollback"); throw error; }
    finally { await fixture.close(); }
  }
// Two append RPCs, one save and one publication each retain their 60s budget.
}, 240000);
