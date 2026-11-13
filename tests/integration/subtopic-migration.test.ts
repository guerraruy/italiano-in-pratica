import { readFileSync, readdirSync } from "node:fs";
import { Client, DatabaseError } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { requireTestEnvironment } from "@/tests/fixtures/test-environment";

// Never use the everyday database, even when this suite is invoked directly.
requireTestEnvironment();
const db = new Client({ connectionString: process.env.TEST_DATABASE_URL, ssl: false, connectionTimeoutMillis: 5000 });
const migrationName = "20261109000000_question_subtopic_metadata.sql";
const migration = readFileSync(`supabase/migrations/${migrationName}`, "utf8");
const foundation = readFileSync("supabase/migrations/20261028000000_minimal_schema.sql", "utf8");
const originalCheck = foundation.slice(foundation.indexOf("    jsonb_typeof(metadata) = 'object'"), foundation.indexOf("\n  ),\n  options jsonb"));
const draft = "40000000-0000-4000-8000-000000000010";
const published = "40000000-0000-4000-8000-000000000007";
const metadataConstraint = "revision_questions_metadata_check";

async function definition() {
  return (await db.query("select pg_get_constraintdef(oid) definition, convalidated from pg_constraint where conrelid='public.revision_questions'::regclass and conname=$1", [metadataConstraint])).rows[0];
}
async function restoreOriginalCheck() {
  await db.query(`alter table public.revision_questions drop constraint ${metadataConstraint}, add constraint ${metadataConstraint} check (${originalCheck})`);
}
// Every probe rolls back, including successful writes, so cases cannot mask each
// other with duplicate IDs/positions or leave invalid content behind.
async function probe(metadata: unknown, revision = draft, role?: number) {
  await db.query("savepoint metadata_probe");
  try {
    if (role !== undefined) {
      await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify(role === 0 ? { role: "anon" } : { role: "authenticated", sub: `10000000-0000-4000-8000-${String(role).padStart(12, "0")}` })]);
      await db.query(role === 0 ? "set local role anon" : "set local role authenticated");
    }
    const result = await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      values ($1,'subtopic-probe',999,'text-input','Domanda sintetica.', $2::jsonb) returning metadata`, [revision, JSON.stringify(metadata)]);
    return { accepted: true, metadata: result.rows[0].metadata };
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
    return { accepted: false, code: error.code, constraint: error.constraint };
  } finally {
    await db.query("rollback to savepoint metadata_probe");
    await db.query("release savepoint metadata_probe");
  }
}
async function dataState() {
  const tables = (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth','supabase_migrations') order by 1,2")).rows;
  const state = [];
  for (const { schemaname, tablename } of tables) {
    // Identifiers come solely from the catalog; quote them independently.
    const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const { rows } = await db.query(`select count(*)::integer count, md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) fingerprint from ${quote(schemaname)}.${quote(tablename)} t`);
    state.push({ table: `${schemaname}.${tablename}`, ...rows[0] });
  }
  return state;
}
async function securityState() {
  return {
    policies: (await db.query("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname")).rows,
    grants: (await db.query("select * from information_schema.role_table_grants where table_schema in ('public','private') order by table_schema,table_name,grantor,grantee,privilege_type")).rows,
    columnGrants: (await db.query("select * from information_schema.role_column_grants where table_schema in ('public','private') order by table_schema,table_name,column_name,grantor,grantee,privilege_type")).rows,
    relations: (await db.query("select c.oid,c.relname,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') order by c.oid")).rows,
    routines: (await db.query("select p.oid,p.proowner,p.proacl::text,p.prosecdef,p.proconfig,pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by p.oid")).rows,
    triggers: (await db.query("select t.oid,pg_get_triggerdef(t.oid) definition,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') order by t.oid")).rows,
    constraints: (await db.query("select c.oid,pg_get_constraintdef(c.oid) definition,c.convalidated from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in ('public','private') and not(c.conrelid='public.revision_questions'::regclass and c.conname=$1) order by c.oid", [metadataConstraint])).rows,
  };
}
beforeAll(async () => {
  await db.connect();
  expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000003'")).rows).toEqual([{ slug: "articoli" }]);
  expect((await db.query("select status from public.edition_revisions where id=$1", [draft])).rows).toEqual([{ status: "draft" }]);
});
afterAll(async () => { await db.end(); });
beforeEach(async () => { await db.query("begin"); });
afterEach(async () => { await db.query("rollback"); });

it("replays the entire established migration chain with a validated six-key constraint", async () => {
  const expected = readdirSync("supabase/migrations").filter(name => name.endsWith(".sql")).map(name => name.split("_")[0]).sort();
  expect((await db.query("select version from supabase_migrations.schema_migrations order by version")).rows.map(row => row.version)).toEqual(expected);
  expect(expected).toHaveLength(27);
  expect(expected.at(-4)).toBe("20261109000000");
  expect(expected.at(-3)).toBe("20261112000000");
  expect(expected.at(-2)).toBe("20261113000000");
  expect(expected.at(-1)).toBe("20261114000000");
  expect(await definition()).toMatchObject({ convalidated: true, definition: expect.stringContaining("subtopic") });
  expect(await probe({ category: "articoli", subtopic: "preposizioni-articolate" })).toEqual({ accepted: true, metadata: { category: "articoli", subtopic: "preposizioni-articolate" } });
});

it.each([undefined, "a", "0", "preposizioni-articolate", "articolo-partitivo", "verbi-e-preposizioni", "a".repeat(120)])("accepts omitted or valid subtopic %s without altering metadata", async subtopic => {
  const metadata = { category: "articoli", ...(subtopic === undefined ? {} : { subtopic }) };
  expect(await probe(metadata)).toEqual({ accepted: true, metadata });
});

it.each([null, "", " ", " tempo", "tempo ", "tempo\n", "tempo\r", "tempo\t", "due parole", "Preposizioni", "à", "argomento_1", "-tempo", "tempo-", "due--trattini", "a.b", "a/b", "a\u0001b", "a".repeat(121), 1, true, [], {}, ["tempo"]])("rejects invalid subtopic %j at the metadata constraint", async subtopic => {
  expect(await probe({ category: "articoli", subtopic })).toEqual({ accepted: false, code: "23514", constraint: metadataConstraint });
});

it.each([{ category: "articoli", other: "x" }, { category: "articoli", subtopic: "tempo", subtopicLabel: "Tempo" }, [], "testo", 1, null])("rejects unexpected fields and malformed metadata %j", async metadata => {
  expect(await probe(metadata)).toMatchObject({ accepted: false });
});

it("upgrades populated storage without changing any row, security object or other constraint, and rolls back atomically", async () => {
  const rows = await dataState();
  const security = await securityState();
  await restoreOriginalCheck();
  const previous = await definition();
  expect(await probe({ category: "articoli", subtopic: "tempo" })).toEqual({ accepted: false, code: "23514", constraint: metadataConstraint });
  await db.query("savepoint before_upgrade");
  await db.query(migration);
  expect(await definition()).toMatchObject({ convalidated: true });
  expect(await probe({ category: "articoli", subtopic: "tempo" })).toMatchObject({ accepted: true });
  expect(await securityState()).toEqual(security);
  expect(await dataState()).toEqual(rows);
  await db.query("rollback to savepoint before_upgrade");
  expect(await definition()).toEqual(previous);
  expect(await probe({ category: "articoli", subtopic: "tempo" })).toMatchObject({ accepted: false, code: "23514", constraint: metadataConstraint });
  expect(await dataState()).toEqual(rows);
});

it("preserves the exact legacy five-key constraint semantics independently of category guards", async () => {
  await db.query("create temp table legacy_metadata (metadata jsonb not null)");
  await db.query(`alter table legacy_metadata add check (${originalCheck})`);
  await db.query("create temp table extended_metadata (metadata jsonb not null)");
  await db.query(`alter table extended_metadata add ${ (await definition()).definition }`);
  // The old CHECK validates object shape/allowed keys, not each key's value.
  // Keep that boundary: category guards and server Zod retain their own rules.
  const cases = [{}, ...["category", "verb", "tense", "person", "pronounVariant"].flatMap(key => [null, "", "   ", 123, [], {}, "valore"].map(value => ({ [key]: value }))),
    { category: "direct-unstressed", pronounVariant: "io" }, { verb: "andare", tense: "presente", person: "io" }, { category: "articoli", extra: true }];
  for (const metadata of cases) {
    const results = [];
    for (const table of ["legacy_metadata", "extended_metadata"]) {
      await db.query("savepoint legacy_case");
      try { await db.query(`insert into ${table}(metadata) values ($1::jsonb)`, [JSON.stringify(metadata)]); results.push(true); }
      catch (error) { if (!(error instanceof DatabaseError)) throw error; results.push(false); }
      finally { await db.query("rollback to savepoint legacy_case"); }
    }
    expect(results[1], JSON.stringify(metadata)).toBe(results[0]);
  }
});

it("retains category guard decisions for personal/impersonal conjugations, pronouns and generic grammar", async () => {
  const cases: Array<[unknown, string]> = [
    [{ category: "articoli" }, draft], [{ category: "articoli", pronounVariant: "io" }, draft], [{ category: "preposizioni" }, draft],
    [{}, draft], [{ category: null }, draft], [{ category: "" }, draft], [{ category: 7 }, draft],
    [{ verb: "andare", tense: "presente", person: "io" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "andare", tense: "gerundio" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "fare", tense: "participio passato" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "andare", tense: "gerundio", person: "io" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "andare", tense: "presente" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "", tense: "presente", person: "io" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "andare", tense: "", person: "io" }, "40000000-0000-4000-8000-000000000003"],
    [{ verb: "andare", tense: "presente", person: "lui" }, "40000000-0000-4000-8000-000000000003"],
    [{ category: "direct-unstressed", pronounVariant: "io" }, "40000000-0000-4000-8000-000000000008"],
    [{ category: "direct-unstressed", pronounVariant: "loro" }, "40000000-0000-4000-8000-000000000008"],
    [{ category: "ne", pronounVariant: "io" }, "40000000-0000-4000-8000-000000000008"],
  ];
  const current: Awaited<ReturnType<typeof probe>>[] = [];
  for (const [metadata, revision] of cases) current.push(await probe(metadata, revision));
  await restoreOriginalCheck();
  for (const [index, [metadata, revision]] of cases.entries()) expect(await probe(metadata, revision)).toEqual(current[index]);
  expect(current.filter(result => result.accepted)).toHaveLength(5);
});

it("leaves the prior constraint and all rows intact when validation fails on incompatible drift", async () => {
  // Model an inconsistent target inside this disposable transaction only.
  await db.query(`alter table public.revision_questions drop constraint ${metadataConstraint}`);
  await db.query("insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values ($1,'drift-probe',999,'text-input','Domanda sintetica.', '{\"category\":\"articoli\",\"subtopic\":null}')", [draft]);
  await db.query(`alter table public.revision_questions add constraint ${metadataConstraint} check (${originalCheck}) not valid`);
  const before = await definition();
  const rows = await dataState();
  await db.query("savepoint failed_upgrade");
  try { await expect(db.query(migration)).rejects.toMatchObject({ code: "23514", constraint: metadataConstraint }); }
  finally { await db.query("rollback to savepoint failed_upgrade"); }
  expect(await definition()).toEqual(before);
  expect(await dataState()).toEqual(rows);
});

it.each([0, 2, 4, 5, 6, 7])("continues denying draft content insertion for non-admin identity %i", async role => {
  expect(await probe({ category: "articoli", subtopic: "tempo" }, draft, role)).toMatchObject({ accepted: false, code: "42501" });
});
it("allows verified admin draft inserts and keeps published metadata immutable", async () => {
  expect(await probe({ category: "articoli", subtopic: "tempo" }, draft, 1)).toMatchObject({ accepted: true });
  expect(await probe({ category: "articoli", subtopic: "tempo" }, published, 1)).toMatchObject({ accepted: false, code: "23514" });
  await db.query("savepoint immutable_update");
  try {
    await expect(db.query("update public.revision_questions set metadata=metadata||'{\"subtopic\":\"tempo\"}'::jsonb where revision_id=$1", [published])).rejects.toMatchObject({ code: "23514" });
  } finally { await db.query("rollback to savepoint immutable_update"); }
});
