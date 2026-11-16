import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";
import { expect, it } from "vitest";
import { connect } from "../fixtures/question-storage";
const migrationName = "20261115040000_incremental_question_administration.sql";

const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
async function snapshot(db: Client, initialTables?: Array<{ schemaname: string; tablename: string }>) {
  const relations = initialTables ?? (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') order by 1,2")).rows;
  const data = [];
  for (const t of relations) data.push({ ...t, ...(await db.query(`select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) fingerprint from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0] });
  return { relations, data,
    classes: (await db.query("select c.oid,c.relname,c.relacl::text,c.relowner,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by c.oid")).rows,
    columns: (await db.query("select a.attrelid,a.attnum,a.attacl::text from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by 1,2")).rows,
    policies: (await db.query("select * from pg_policies where schemaname in ('public','private','auth') order by schemaname,tablename,policyname")).rows,
    functions: (await db.query("select p.oid,p.proowner,p.proacl::text,p.prosecdef,p.proconfig,pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','auth') order by p.oid")).rows,
    constraints: (await db.query("select oid,pg_get_constraintdef(oid) definition,convalidated from pg_constraint where connamespace in (select oid from pg_namespace where nspname in ('public','private','auth')) order by oid")).rows,
    triggers: (await db.query("select t.oid,t.tgenabled,pg_get_triggerdef(t.oid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by t.oid")).rows,
  };
}

it("applies forward to a separate populated legacy database with exact pre-existing data, security, routines and FKs preserved", async () => {
  const owner = await connect();
  const name = `iip_sqs06_${randomUUID().replaceAll("-", "")}`;
  let db: Client | undefined, created = false;
  try {
    // Bind Docker access to the disposable server already asserted above.
    // Never inspect/adopt the everyday project or dump its data.
    const ids = execFileSync("docker", ["ps", "-q", "--filter", "publish=55422"], { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
    expect(ids).toHaveLength(1);
    const [container] = JSON.parse(execFileSync("docker", ["inspect", ids[0]], { encoding: "utf8" }));
    expect(container.Config.Labels["com.supabase.cli.project"]).toMatch(/^iip-tests-[a-f0-9]{12}$/);
    expect(container.NetworkSettings.Ports["5432/tcp"]).toEqual([{ HostIp: "127.0.0.1", HostPort: "55422" }]);
    // Copy actual platform Auth definitions, not a mock Auth schema. No data,
    // credentials or dump text is logged. Application-owned Auth trigger is
    // recreated by its original migration after the rest of the legacy chain.
    // Auth definitions are owned by the test database owner in the clone:
    // postgres cannot assume Supabase's internal platform owner roles. The
    // original application migrations supply their exact ACLs/owners below.
    const platform = execFileSync("docker", ["exec", ids[0], "pg_dump", "-U", "postgres", "-d", "postgres", "--schema-only", "--schema=auth", "--schema=extensions", "--no-owner", "--no-privileges", "--no-publications", "--no-subscriptions"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const appTrigger = /^CREATE TRIGGER create_student_profile[^;]+;\n/gm;
    expect(platform.match(appTrigger)).toHaveLength(1);
    // pg_dump's psql-only restriction directives are unnecessary for pg.query.
    const authSchema = platform.replace(appTrigger, "").replace(/^\\(?:un)?restrict .*\n/gm, "");
    await owner.query(`create database ${quote(name)}`); created = true;
    const url = new URL(process.env.TEST_DATABASE_URL!); url.pathname = `/${name}`;
    db = new Client({ connectionString: url.href, ssl: false, connectionTimeoutMillis: 5000 }); await db.connect();
    expect((await db.query("select current_database() name")).rows[0].name).toBe(name);
    await db.query(authSchema);
    const prior = readdirSync("supabase/migrations").filter(n => n.endsWith(".sql") && n < migrationName).sort();
    for (const file of prior) { await db.query("begin"); await db.query(readFileSync(`supabase/migrations/${file}`, "utf8")); await db.query("commit"); }
    await db.query(readFileSync("supabase/seed.sql", "utf8"));
    expect((await db.query("select count(*)::int n from public.attempt_answers")).rows[0].n).toBeGreaterThan(0);
    const before = await snapshot(db);
    await db.query("begin"); await db.query(readFileSync(`supabase/migrations/${migrationName}`, "utf8")); await db.query("commit");
    const after = await snapshot(db, before.relations);
    expect(after.data).toEqual(before.data);
    const addedPolicies = after.policies.filter(p => ["qs_legacy_revision_insert", "qs_legacy_copy_source"].includes(p.policyname));
    expect(addedPolicies.map(p => p.policyname).sort()).toEqual(["qs_legacy_copy_source", "qs_legacy_revision_insert"]);
    expect(addedPolicies.every(p => p.permissive === "RESTRICTIVE" && p.cmd === "INSERT" && ["authenticated", "{authenticated}"].includes(String(p.roles)))).toBe(true);
    expect(after.policies.filter(p => !addedPolicies.includes(p))).toEqual(before.policies);
    // New objects are allowed; every pre-existing object must be byte-identical.
    for (const key of ["classes", "functions", "constraints", "triggers"] as const) {
      const ids = new Set(before[key].map(v => v.oid));
      expect(after[key].filter(v => ids.has(v.oid)), key).toEqual(before[key]);
    }
    const relids = new Set(before.columns.map(v => v.attrelid));
    expect(after.columns.filter(v => relids.has(v.attrelid))).toEqual(before.columns);
    expect((await db.query("select count(*)::int n from private.revision_storage")).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from private.draft_copy_jobs")).rows[0].n).toBe(0);
  } finally {
    await db?.end();
    if (created) await owner.query(`drop database ${quote(name)}`);
    await owner.end();
  }
}, 60000);
