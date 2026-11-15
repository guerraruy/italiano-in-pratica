import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { denied, foundationFixture, member, put, question, tables } from "../fixtures/question-storage";

let f: Awaited<ReturnType<typeof openAdminAuthFixture>>, version: string, revision: string;
const marker = `SQS02_SECRET_${randomUUID()}`;
const actors: Array<{ name: string; client: SupabaseClient; id?: string; token?: string; role: string }> = [];
beforeAll(async () => {
  f = await openAdminAuthFixture();
  const content = await foundationFixture(f.db); revision = content.revision;
  version = await put(f.db, content.edition, question("secret", { prompt: marker, acceptedAnswers: [marker], explanation: marker }));
  await member(f.db, revision, version);
  // Intentionally retained immutable synthetic content is removed with the
  // owning disposable stack, never with an immutability bypass/cleanup RPC.
  actors.push({ name: "anon", client: f.client(), role: "anon" });
  for (const role of ["student", "admin"]) {
    for (const state of ["unverified", "pending", "approved", "rejected", "suspended"]) {
      const user = await f.identity(role, state === "unverified" ? "approved" : state);
      const client = f.client();
      expect((await client.auth.signInWithPassword(user)).error).toBeNull();
      const token = (await client.auth.getSession()).data.session!.access_token;
      if (state === "unverified") await f.db.query("update auth.users set email_confirmed_at=null where id=$1", [user.id]);
      actors.push({ name: `${role}-${state}`, client, id: user.id, token, role: "authenticated" });
    }
  }
  actors.push({ name: "service", client: createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }), role: "service_role" });
}, 60000);
afterAll(async () => { await f?.close(); });

it.each(["anon", ...["student", "admin"].flatMap(role => ["unverified", "pending", "approved", "rejected", "suspended"].map(s => `${role}-${s}`)), "service"])("denies raw data, writes and helper/version-identifier access for %s", async name => {
  const actor = actors.find(a => a.name === name)!;
  await f.db.query("begin");
  try {
    await f.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: actor.role, ...(actor.id ? { sub: actor.id } : {}) })]);
    await f.db.query(`set local role ${actor.role}`);
    for (const table of tables) {
      for (const sql of [`select * from private.${table}`, `delete from private.${table}`, `update private.${table} set ${table === "question_versions" || table === "question_version_keys" ? "version_id=version_id" : "revision_id=revision_id"}`]) {
        await denied(f.db, sql, [], "42501");
      }
    }
    await denied(f.db, "select * from private.question_versions where version_id=$1", [version], "42501");
    await denied(f.db, "select private.qs_question_document($1)", [version], "42501");
    await denied(f.db, "select private.qs_put_question($1,$2)", [randomUUID(), JSON.stringify(question())], "42501");
    await denied(f.db, "insert into private.question_versions default values", [], "42501");
    await denied(f.db, "insert into private.revision_question_memberships default values", [], "42501");
  } finally { await f.db.query("rollback"); }
  // Actual JWT/PostgREST calls also deny private-schema discovery/execution.
  for (const table of tables) {
    const result = await actor.client.schema("private").from(table).select("*");
    expect(result.error).not.toBeNull(); expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toContain(marker);
  }
  const lookup = await actor.client.schema("private").rpc("qs_question_document", { target: version });
  expect(lookup.error).not.toBeNull(); expect(lookup.data).toBeNull();
  expect((await actor.client.rpc("qs_put_question", { target: randomUUID(), document: question() })).error).not.toBeNull();
});

it("keeps default-deny RLS behind the revoked grants, including for a verified approved administrator", async () => {
  const admin = actors.find(a => a.name === "admin-approved")!;
  await f.db.query("begin");
  try {
    // Test RLS separately from ACL denial; temporary owner grants roll back.
    for (const table of tables) await f.db.query(`grant select on private.${table} to authenticated`);
    await f.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: "authenticated", sub: admin.id })]);
    await f.db.query("set local role authenticated");
    for (const table of tables) expect((await f.db.query(`select * from private.${table}`)).rows).toEqual([]);
    expect((await f.db.query("select private.is_admin() allowed")).rows[0].allowed).toBe(true);
  } finally { await f.db.query("rollback"); }
});

it("protects all new tables/functions by explicit ACL, empty search paths and bounded owner helpers; adds no public entry point", async () => {
  const relations = (await f.db.query("select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relname=any($1)", [tables])).rows;
  expect(relations).toHaveLength(tables.length); expect(relations.every(r => r.relrowsecurity)).toBe(true);
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const table of tables) for (const permission of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
      expect((await f.db.query("select has_table_privilege($1,$2,$3) allowed", [role, `private.${table}`, permission])).rows[0].allowed).toBe(false);
    }
  }
  const functions = (await f.db.query("select p.oid,p.proname,p.proconfig,p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and left(p.proname,3)='qs_'")).rows;
  expect(functions.length).toBeGreaterThan(15);
  for (const routine of functions) {
    expect(routine.proconfig).toContain('search_path=""');
    if (routine.prosecdef) expect(routine.proconfig).toContain("statement_timeout=60s");
    for (const role of ["anon", "authenticated", "service_role"]) expect((await f.db.query("select has_function_privilege($1,$2,'EXECUTE') allowed", [role, routine.oid])).rows[0].allowed).toBe(false);
  }
  expect((await f.db.query("select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(proname,3)='qs_'")).rows).toEqual([]);
  expect((await f.db.query("select * from pg_policies where schemaname='private' and tablename=any($1)", [tables])).rows).toEqual([]);
});

it("preserves legacy public DTO allowlists without leaking new draft text, keys, UUIDs or key-bearing hashes", async () => {
  for (const actor of actors.filter(a => ["anon", "student-approved", "admin-approved"].includes(a.name))) {
    const result = await actor.client.from("revision_questions").select("*").eq("revision_id", "40000000-0000-4000-8000-000000000001");
    expect(result.error).toBeNull(); expect(result.data!.length).toBeGreaterThan(0);
    expect(Object.keys(result.data![0]).sort()).toEqual(["revision_id", "question_id", "position", "type", "prompt", "metadata", "options"].sort());
    for (const data of [result, await actor.client.from("published_revisions").select("*")]) {
      expect(JSON.stringify(data)).not.toContain(marker); expect(JSON.stringify(data)).not.toContain(version);
      expect(JSON.stringify(data)).not.toMatch(/version_id|content_hash|accepted_answers|correct_option_id/);
    }
  }
});
