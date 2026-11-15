import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (group: number, n: number) => `${group}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error("Set TEST_DATABASE_URL to the disposable local database.");
const url = new URL(connectionString);
if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.port !== "55422" || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) {
  throw new Error("RLS tests require the disposable loopback database on port 55422 without URL options.");
}
const db = new Client({ connectionString, ssl: false, connectionTimeoutMillis: 5000 });
async function asUser(n?: number, extra = {}) {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({
    ...(n ? { sub: id(1, n) } : {}), role: n ? "authenticated" : "anon", ...extra,
  })]);
  await db.query(n ? "set local role authenticated" : "set local role anon");
}
async function denied(sql: string, params: unknown[] = [], code = "42501") {
  await db.query("savepoint forbidden");
  try { await expect(db.query(sql, params)).rejects.toMatchObject({ code }); }
  finally { await db.query("rollback to savepoint forbidden"); await db.query("release savepoint forbidden"); }
}
async function rows(sql: string, params: unknown[] = []) { return (await db.query(sql, params)).rows; }
// Inventory counts describe the seeded content, not additional legitimate local imports.
const seedQuizzes = [1, 2, 3].map((n) => id(2, n));
const seedEditions = [1, 2, 3, 4, 5].map((n) => id(3, n));
const seedRevisions = Array.from({ length: 10 }, (_, i) => id(4, i + 1));

beforeAll(async () => {
  await db.connect();
  expect(await rows("select slug from public.quizzes where id=$1", [id(2, 1)]))
    .toEqual([{ slug: "ripasso-sintetico" }]);
});
afterAll(async () => { await db.end(); });
beforeEach(async () => {
  await db.query("begin");
  // Give every status an actual private record: empty results must prove filtering.
  for (const n of [3, 4, 5, 6, 7]) {
    await db.query(`insert into public.attempts(id,user_id,edition_id,revision_id,item_count,correct_count)
      values ($1,$2,$3,$4,1,1)`, [id(5, n), id(1, n), id(3, 1), id(4, 1)]);
    await db.query(`insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct)
      values ($1,$2,'andare-1',0,'vado',true)`, [id(5, n), id(4, 1)]);
  }
});
afterEach(async () => { await db.query("rollback"); });

describe("rls-foundation", () => {
  it("enables RLS for every application table and removes dangerous inherited grants", async () => {
    const tables = await rows("select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'");
    expect(tables).toHaveLength(11);
    expect(tables.every((t) => t.relrowsecurity)).toBe(true);
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const table of tables) {
        for (const privilege of ["TRUNCATE", "TRIGGER", "REFERENCES"]) {
          expect((await rows("select has_table_privilege($1,$2,$3) as allowed", [role, `public.${table.relname}`, privilege]))[0].allowed).toBe(false);
        }
      }
    }
    await db.query("set local role service_role");
    await denied("select * from public.revision_answer_keys");
  });

  it("allows only published public data to anonymous direct queries and projections", async () => {
    await asUser();
    expect(await rows("select * from public.quizzes where id=any($1)", [seedQuizzes])).toHaveLength(3);
    expect(await rows("select * from public.quiz_editions where id=any($1)", [seedEditions])).toHaveLength(5);
    expect(await rows("select * from public.revision_questions where revision_id=any($1)", [seedRevisions])).toHaveLength(144);
    const revisions = await rows("select * from public.published_revisions where id=any($1)", [seedRevisions]);
    expect(revisions).toHaveLength(5);
    expect(Object.keys(revisions[0]).sort()).toEqual(["id", "edition_id", "number", "schema_version", "title", "settings", "filters"].sort());
    expect(await rows("select * from public.revision_questions where revision_id=$1", [id(4, 3)])).toEqual([]);
    for (const table of ["edition_revisions", "revision_answer_keys", "profiles", "attempts", "attempt_answers", "account_approval_events"]) {
      await denied(`select * from public.${table}`);
    }
    await denied("select * from public.get_my_account_status()");
    await denied("insert into public.quizzes(slug,title) values ('forged','Falso')");
  });

  it.each(["unpublished", "archived"])("hides %s editions, questions and revision projections", async (visibility) => {
    await db.query("update public.quiz_editions set visibility=$1", [visibility]);
    await asUser();
    for (const table of ["quizzes", "quiz_editions", "published_revisions", "revision_questions"]) {
      expect(await rows(`select * from public.${table}`)).toEqual([]);
    }
  });

  it.each([2, 3])("limits approved student %i to their own profile/history", async (n) => {
    await asUser(n);
    expect(await rows("select id from public.profiles")).toEqual([{ id: id(1, n) }]);
    expect(await rows("select user_id from public.attempts")).toEqual([{ user_id: id(1, n) }]);
    expect(await rows("select * from public.attempt_answers")).toHaveLength(n === 2 ? 6 : 1);
    expect(await rows("select * from public.profiles where id=$1", [id(1, n === 2 ? 3 : 2)])).toEqual([]);
    expect(await rows("select * from public.attempts where user_id<>$1", [id(1, n)])).toEqual([]);
    expect(await rows("select * from public.account_approval_events")).toEqual([]);
    expect(await rows("select * from public.revision_answer_keys")).toEqual([]);
    expect(await rows("select * from public.edition_revisions")).toEqual([]);
    expect(await rows("select * from public.revision_questions where revision_id=any($1)", [seedRevisions])).toHaveLength(144);
  });

  it.each([[4, "pending"], [5, "rejected"], [6, "suspended"], [7, "pending"]] as const)(
    "restricts identity %i (%s) while returning safe own status and public data", async (n, state) => {
      await asUser(n);
      expect(await rows("select * from public.get_my_account_status()"))
        .toEqual([{ role: "student", approval_status: state, email_verified: n !== 7 }]);
      for (const table of ["profiles", "attempts", "attempt_answers", "revision_answer_keys", "edition_revisions", "account_approval_events"]) {
        expect(await rows(`select * from public.${table}`)).toEqual([]);
      }
      expect(await rows("select * from public.revision_questions where revision_id=any($1)", [seedRevisions])).toHaveLength(144);
      expect((await db.query("update public.profiles set approval_status='approved' where id=$1 returning *", [id(1, n)])).rows).toEqual([]);
    });

  it("checks verification and live status instead of stale/forged JWT authorization claims", async () => {
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [id(1, 2)]);
    await asUser(2, { user_metadata: { role: "admin" }, app_metadata: { approval_status: "approved" }, email_verified: true });
    expect(await rows("select * from public.attempts")).toEqual([]);
    expect(await rows("select * from public.revision_answer_keys")).toEqual([]);
    await db.query("reset role");
    await db.query("update auth.users set email_confirmed_at=now() where id=$1", [id(1, 2)]);
    await asUser(2);
    expect(await rows("select * from public.attempts")).toHaveLength(1);
    await asUser(1);
    await db.query("update public.profiles set approval_status='suspended' where id=$1", [id(1, 2)]);
    await asUser(2);
    expect(await rows("select * from public.attempts")).toEqual([]);
  });

  it.each([2, 4, 5, 6, 7])("rejects identity %i privilege escalation, forged grading and administrative writes", async (n) => {
    await asUser(n, { user_metadata: { role: "admin", approval_status: "approved" } });
    await denied("update public.profiles set role='admin' where id=$1", [id(1, n)]);
    await denied("insert into public.profiles(id,role,approval_status) values ($1,'admin','approved')", [id(1, n)]);
    expect(await rows("update public.profiles set approval_status='approved' where id=$1 returning *", [id(1, n)])).toEqual([]);
    expect(await rows("update public.quiz_editions set visibility='archived' returning *")).toEqual([]);
    expect(await rows("update public.edition_revisions set title='Falso' returning *")).toEqual([]);
    expect(await rows("delete from public.revision_answer_keys returning *")).toEqual([]);
    await denied("insert into public.quizzes(slug,title) values ('forged','Falso')");
    await denied("update public.attempts set correct_count=0");
    await denied("update public.attempt_answers set is_correct=true");
    await denied("insert into public.attempts(user_id,edition_id,revision_id,item_count,correct_count) values ($1,$2,$3,1,1)", [id(1, 3), id(3, 1), id(4, 1)]);
    await denied("insert into public.account_approval_events(applicant_id,actor_id,previous_status,new_status) values ($1,$2,'pending','approved')", [id(1, 4), id(1, 1)]);
  });

  it("allows only verified provisioned admins to inspect/edit content and audit approval changes", async () => {
    await asUser(1);
    expect(await rows("select * from public.edition_revisions where id=any($1)", [seedRevisions])).toHaveLength(10);
    expect(await rows("select * from public.revision_answer_keys where revision_id=any($1)", [seedRevisions])).toHaveLength(288);
    expect(await rows("select * from public.profiles where id=any($1)", [Array.from({ length: 7 }, (_, i) => id(1, i + 1))])).toHaveLength(7);
    // No operational need for administrators to browse learner responses.
    expect(await rows("select * from public.attempts")).toEqual([]);
    expect(await rows("select * from public.attempt_answers")).toEqual([]);
    expect(await rows("update public.revision_questions set prompt='Bozza corretta' where revision_id=$1 returning question_id", [id(4, 3)])).toHaveLength(30);
    await db.query("update public.profiles set approval_status='approved' where id=$1", [id(1, 4)]);
    expect(await rows("select applicant_id,actor_id,previous_status,new_status from public.account_approval_events where applicant_id=$1", [id(1, 4)]))
      .toEqual([{ applicant_id: id(1, 4), actor_id: id(1, 1), previous_status: "pending", new_status: "approved" }]);
    await denied("update public.profiles set approval_status='approved' where id=$1", [id(1, 7)], "23514");
    expect(await rows("update public.profiles set approval_status='suspended' where id=$1 returning *", [id(1, 1)])).toEqual([]);
    await denied("update public.profiles set role='admin' where id=$1", [id(1, 2)]);
    await db.query("reset role");
    await db.query("update auth.users set email_confirmed_at=null where id=$1", [id(1, 1)]);
    await asUser(1);
    expect(await rows("select * from public.revision_answer_keys")).toEqual([]);
  });

  it("retains published snapshot/question/key immutability even for admins", async () => {
    await asUser(1);
    for (const sql of [
      "update public.edition_revisions set title='Falso' where id=$1",
      "delete from public.edition_revisions where id=$1",
      "update public.revision_questions set prompt='Falso' where revision_id=$1",
      "delete from public.revision_answer_keys where revision_id=$1",
      "insert into public.revision_questions(revision_id,question_id,position,type,prompt) values ($1,'forged',99,'text-input','Falso')",
    ]) await denied(sql, [id(4, 1)], "23514");
  });

  it("ignores signup role/status metadata and creates only a pending student", async () => {
    await db.query(`insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data) values ($1,'forged@example.invalid',
      '{"role":"admin","approval_status":"approved"}','{"role":"admin"}')`, [id(1, 8)]);
    await asUser(8);
    expect(await rows("select * from public.get_my_account_status()"))
      .toEqual([{ role: "student", approval_status: "pending", email_verified: false }]);
    expect(await rows("select * from public.revision_answer_keys")).toEqual([]);
  });

  it("audits exposed views/functions, safe search paths and future object defaults", async () => {
    expect(await rows("select viewname from pg_views where schemaname='public'"))
      .toEqual([{ viewname: "published_revisions" }]);
    const functions = await rows(`select p.proname,p.prosecdef,p.proconfig,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','private') order by p.proname`);
    expect(functions.filter((f) => f.anon).map((f) => f.proname)).toEqual([]);
    expect(functions.filter((f) => f.authenticated).map((f) => f.proname))
      .toEqual(["append_quiz_questions", "create_quiz_correction", "delete_quiz_group", "get_my_account_status", "get_my_attempt", "get_my_progress", "import_quiz_draft", "is_admin", "is_approved_learner", "list_my_attempts", "list_student_accounts", "manage_quiz_edition", "my_account_status", "preview_quiz_group_deletion", "publish_quiz_draft", "question_primary_category", "rename_quiz_group", "save_category_display", "save_quiz_draft", "transition_student_account"]);
    expect(functions.filter((f) => f.prosecdef).every((f) => f.proconfig.includes('search_path=""'))).toBe(true);
    await db.query("create table public.future_private_probe(secret text)");
    await db.query("create function public.future_private_rpc() returns text language sql as $$ select 'secret'::text $$");
    await asUser(4);
    await denied("select * from public.future_private_probe");
    await denied("select public.future_private_rpc()");
    await denied("select public.guard_revision_snapshot()");
    await denied("select private.create_profile()");
    await denied("create view public.forged_view as select * from public.profiles");
    await denied("select * from public.get_my_account_status($1)", [id(1, 2)], "42883");
  });
});
