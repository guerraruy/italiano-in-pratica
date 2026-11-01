import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { validateQuizJson } from "@/lib/validation/import-schema";

const uuid = (group: number, n: number) => `${group}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rev = (n: number) => uuid(4, n);
const edition = (n: number) => uuid(3, n);
const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error("Set TEST_DATABASE_URL to the disposable local database.");
const url = new URL(connectionString);
if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.port !== "55422" || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) {
  throw new Error("Schema tests only allow the disposable loopback PostgreSQL database on port 55422; URL options are refused.");
}
const db = new Client({ connectionString, ssl: false, connectionTimeoutMillis: 5000 });

async function rejects(sql: string, code: string, params: unknown[] = []) {
  await db.query("savepoint negative_case");
  try {
    await expect(db.query(sql, params)).rejects.toMatchObject({ code });
  } finally {
    await db.query("rollback to savepoint negative_case");
    await db.query("release savepoint negative_case");
  }
}

beforeAll(async () => {
  await db.connect();
  // Refuse mutations unless this is the expected synthetic fixture database.
  const marker = await db.query("select slug from public.quizzes where id = $1", [uuid(2, 1)]);
  expect(marker.rows).toEqual([{ slug: "ripasso-sintetico" }]);
});
afterAll(async () => { await db.end(); });
beforeEach(async () => { await db.query("begin"); });
afterEach(async () => { await db.query("rollback"); });

describe("schema", () => {
  it("stores independently published 30/40 editions plus editable drafts", async () => {
    const result = await db.query(`select e.number, r.status, count(q.*)::int as count
      from public.quiz_editions e join public.edition_revisions r on r.edition_id = e.id
      join public.revision_questions q on q.revision_id = r.id
      where e.quiz_id='20000000-0000-4000-8000-000000000001' group by e.number, r.status order by e.number, r.status`);
    expect(result.rows).toEqual([
      { number: 1, status: "draft", count: 30 }, { number: 1, status: "published", count: 30 },
      { number: 2, status: "draft", count: 40 }, { number: 2, status: "published", count: 40 },
    ]);
    const live = await db.query("select active_revision_id from public.quiz_editions where visibility = 'published' and quiz_id='20000000-0000-4000-8000-000000000001' order by number");
    expect(live.rows.map((r) => r.active_revision_id)).toEqual([rev(1), rev(2)]);
  });

  it.each([[1, "edition-1.json"], [2, "edition-2.json"], [5, "pronouns-1.json"], [6, "pronouns-2.json"], [7, "articles-1.json"]] as const)("round trips revision %i (%s) through the JSON v1 publication validator", async (n, file) => {
    const raw = readFileSync(`tests/fixtures/database/${file}`, "utf8");
    const expected = JSON.parse(raw);
    const snapshot = (await db.query(`select r.*, e.number as edition_number, q.slug, q.title as quiz_title, q.description, q.level
      from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id
      join public.quizzes q on q.id=e.quiz_id where r.id=$1`, [rev(n)])).rows[0];
    expect(snapshot.import_fingerprint).toBe(createHash("sha256").update(raw).digest("hex"));
    expect(snapshot.import_origin).toBe(`local-fixture:${file}`);
    const rows = await db.query(`select q.*, k.correct_option_id, k.accepted_answers, k.explanation
      from public.revision_questions q join public.revision_answer_keys k using (revision_id, question_id, type)
      where revision_id = $1 order by position`, [rev(n)]);
    const questions = rows.rows.map((q) => ({ id: q.question_id, type: q.type, prompt: q.prompt, metadata: q.metadata,
      ...(q.type === "text-input" ? { acceptedAnswers: q.accepted_answers } : { options: q.options, correctOptionId: q.correct_option_id }), explanation: q.explanation }));
    expect(questions).toEqual(expected.questions);
    const restored = {
      schemaVersion: snapshot.schema_version,
      quiz: { slug: snapshot.slug, title: snapshot.quiz_title, description: snapshot.description, level: snapshot.level },
      edition: { number: snapshot.edition_number, title: snapshot.title, settings: snapshot.settings },
      filters: snapshot.filters, questions,
    };
    expect(restored).toEqual(expected);
    expect(validateQuizJson(JSON.stringify(restored), { mode: "publish" })).toMatchObject({ success: true, warnings: [] });
  });

  it("maps profiles to Auth and contains all role/status fixtures without passwords", async () => {
    const rows = await db.query(`select p.role, p.approval_status, u.encrypted_password
      from public.profiles p join auth.users u on p.id = u.id where p.id=any($1) order by p.id`,
      [Array.from({ length: 7 }, (_, i) => uuid(1, i + 1))]);
    expect(rows.rows).toHaveLength(7);
    expect(new Set(rows.rows.map((r) => r.approval_status))).toEqual(new Set(["pending", "approved", "rejected", "suspended"]));
    expect(rows.rows.filter((r) => r.role === "admin")).toHaveLength(1);
    expect(rows.rows.every((r) => !r.encrypted_password)).toBe(true);
    await rejects("insert into public.profiles(id) values ($1)", "23503", [uuid(9, 1)]);
    await rejects("insert into public.profiles(id) values ($1)", "23505", [uuid(1, 2)]);
    await rejects("update public.profiles set approval_status = 'unknown' where id = $1", "23514", [uuid(1, 2)]);
    await rejects("update public.profiles set role = 'owner' where id = $1", "23514", [uuid(1, 2)]);
  });

  it("enforces quiz slugs, edition/revision numbering, stable question IDs and order", async () => {
    await rejects("insert into public.quizzes(slug,title,primary_category) values ('ripasso-sintetico','Duplicato','conjugation')", "23505");
    await rejects("insert into public.quiz_editions(quiz_id,number) values ($1,1)", "23505", [uuid(2, 1)]);
    await rejects("update public.edition_revisions set number = 1 where id = $1", "23505", [rev(3)]);
    await rejects("update public.quiz_editions set number = 0 where id = $1", "23514", [edition(1)]);
    await rejects("update public.revision_questions set question_id = 'andare-1' where revision_id = $1 and question_id = 'andare-2'", "23505", [rev(3)]);
    await rejects("update public.revision_questions set position = 0 where revision_id = $1 and question_id = 'andare-2'", "23505", [rev(3)]);
    // Repeated persons/variants with different IDs are deliberately valid.
    const rows = await db.query("select metadata->>'person' as person, count(*)::int as count from public.revision_questions where revision_id=$1 and metadata ? 'person' group by 1", [rev(1)]);
    expect(rows.rows).toHaveLength(6);
    expect(rows.rows.every((r) => r.count === 5)).toBe(true);
  });

  it("enforces immutable primary category and category → edition → revision ownership", async () => {
    expect((await db.query("select primary_category from public.quizzes where id in ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000003') order by id")).rows).toEqual([
      { primary_category: "conjugation" }, { primary_category: "pronouns" }, { primary_category: "grammar:articoli" },
    ]);
    await rejects("update public.quizzes set primary_category='pronouns' where id=$1", "23514", [uuid(2, 1)]);
    await rejects("update public.quiz_editions set quiz_id=$1 where id=$2", "23514", [uuid(2, 2), edition(1)]);
    await rejects("update public.edition_revisions set edition_id=$1 where id=$2", "23514", [edition(3), rev(3)]);
    await rejects(`update public.revision_questions set metadata='{"category":"articoli"}' where revision_id=$1`, "23514", [rev(3)]);
    await rejects(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'foreign-category',999,'text-input','Articolo','{"category":"articoli"}')`, "23514", [rev(3)]);
  });

  it("requires active revisions to be published and owned by the edition", async () => {
    await rejects("update public.quiz_editions set active_revision_id = $1 where id = $2", "23503", [rev(2), edition(1)]);
    await rejects("update public.quiz_editions set active_revision_id = $1 where id = $2", "23514", [rev(3), edition(1)]);
    await rejects("update public.quiz_editions set active_revision_id = null where id = $1", "23514", [edition(1)]);
  });

  it("rejects edits, deletes, inserts and moves involving published questions/keys", async () => {
    for (const table of ["revision_questions", "revision_answer_keys"]) {
      await rejects(`delete from public.${table} where revision_id = $1`, "23514", [rev(1)]);
      await rejects(`update public.${table} set question_id = 'changed' where revision_id = $1`, "23514", [rev(1)]);
      await rejects(`update public.${table} set revision_id = $1 where revision_id = $2`, "23514", [rev(1), rev(3)]);
      await rejects(`update public.${table} set revision_id = $1 where revision_id = $2`, "23514", [rev(3), rev(1)]);
    }
    await rejects("insert into public.revision_questions(revision_id,question_id,position,type,prompt) values ($1,'new',99,'text-input','Domanda')", "23514", [rev(1)]);
    await rejects("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) values ($1,'new','text-input',array['risposta'])", "23514", [rev(1)]);
  });

  it("freezes published revision metadata, provenance and status", async () => {
    for (const change of ["title = 'Cambiato'", "status = 'draft', published_at = null", "import_origin = 'changed'", "edition_id = '30000000-0000-4000-8000-000000000002'", "filters = '[]'"]) {
      await rejects(`update public.edition_revisions set ${change} where id = $1`, "23514", [rev(1)]);
    }
    await rejects("delete from public.edition_revisions where id = $1", "23514", [rev(1)]);
    await rejects("insert into public.edition_revisions(edition_id,number,title,status,published_at,settings) select edition_id,99,title,'published',now(),settings from public.edition_revisions where id=$1", "23514", [rev(1)]);
  });

  it("allows draft edits, but blocks publication with missing or mismatched keys", async () => {
    await db.query("update public.revision_questions set prompt='Nuova domanda' where revision_id=$1 and question_id='andare-1'", [rev(3)]);
    await db.query("update public.revision_answer_keys set accepted_answers=array['nuova risposta'] where revision_id=$1 and question_id='andare-1'", [rev(3)]);
    await db.query("update public.revision_answer_keys set correct_option_id='missing' where revision_id=$1 and question_id='direct-unstressed-io'", [rev(8)]);
    await rejects("update public.edition_revisions set status='published',published_at=now() where id=$1", "23514", [rev(8)]);
    await db.query("delete from public.revision_answer_keys where revision_id=$1 and question_id='andare-1'", [rev(3)]);
    await rejects("update public.edition_revisions set status='published',published_at=now() where id=$1", "23514", [rev(3)]);
  });

  it("pins historical attempts and answers while a corrected revision becomes active", async () => {
    await db.query("update public.revision_answer_keys set accepted_answers=array['correzione sintetica'] where revision_id=$1 and question_id='andare-1'", [rev(3)]);
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [rev(3)]);
    await db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [rev(3), edition(1)]);
    const history = await db.query(`select a.revision_id, a.correct_count, b.response, k.accepted_answers
      from public.attempts a join public.attempt_answers b on b.attempt_id=a.id
      join public.revision_answer_keys k on k.revision_id=b.revision_id and k.question_id=b.question_id where a.id=$1 and b.question_id='andare-1'`, [uuid(5, 1)]);
    expect(history.rows).toEqual([{ revision_id: rev(1), correct_count: 6, response: "vado", accepted_answers: ["vado"] }]);
    await rejects("update public.attempts set edition_id=$1 where id=$2", "23503", [edition(2), uuid(5, 1)]);
    await rejects("update public.attempt_answers set revision_id=$1 where attempt_id=$2", "23503", [rev(3), uuid(5, 1)]);
    await rejects("update public.attempt_answers set question_id='missing' where attempt_id=$1 and question_id='andare-1'", "23503", [uuid(5, 1)]);
    await rejects("delete from public.edition_revisions where id=$1", "23514", [rev(1)]);
  });

  it("rejects invalid saved attempts, answer keys and approval relationships", async () => {
    await rejects("update public.attempts set correct_count=7 where id=$1", "23514", [uuid(5, 1)]);
    await rejects("update public.attempts set revision_id=$1 where id=$2", "23514", [rev(3), uuid(5, 1)]);
    await rejects("update public.revision_answer_keys set accepted_answers='{}' where revision_id=$1 and question_id='andare-1'", "23514", [rev(3)]);
    await rejects("update public.revision_answer_keys set type='multiple-choice',accepted_answers=null,correct_option_id='a' where revision_id=$1 and question_id='andare-1'", "23503", [rev(3)]);
    await rejects("update public.account_approval_events set actor_id=$1", "23503", [uuid(9, 1)]);
    await rejects("update public.account_approval_events set new_status=previous_status", "23514");
  });

  it("keeps public question storage free of private columns and applies RLS grants", async () => {
    const columns = await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='revision_questions'");
    expect(columns.rows.map((r) => r.column_name).sort()).toEqual(["revision_id", "question_id", "position", "type", "prompt", "metadata", "options"].sort());
    const rls = await db.query("select relrowsecurity from pg_class where oid='public.revision_questions'::regclass");
    expect(rls.rows).toEqual([{ relrowsecurity: true }]);
    await db.query("set local role anon");
    await rejects("select * from public.revision_answer_keys", "42501");
    await db.query("reset role");
    await db.query("set local role authenticated");
    expect((await db.query("select * from public.profiles")).rows).toEqual([]);
    await db.query("reset role");
  });

  it("serializes publication against concurrent draft edits", async () => {
    const other = new Client({ connectionString, ssl: false });
    await other.connect();
    try {
      await db.query("update public.revision_questions set prompt='Modifica concorrente' where revision_id=$1 and question_id='andare-1'", [rev(3)]);
      await other.query("set statement_timeout='250ms'");
      await expect(other.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [rev(3)])).rejects.toMatchObject({ code: "57014" });
      // Roll back the edit and allow the waiting publication; clean it up below.
      await db.query("rollback");
      await other.query("begin");
      await other.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [rev(3)]);
      await other.query("rollback");
    } finally { await other.query("rollback"); await other.end(); }
  });
});
