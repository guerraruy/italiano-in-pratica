import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";
import { expect, it } from "vitest";
import { connect } from "../fixtures/question-storage";
const migrationName = "20261116020000_companion_lifecycle.sql";

const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
async function snapshot(db: Client, initialTables?: Array<{ schemaname: string; tablename: string }>) {
  const relations = initialTables ?? (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') order by 1,2")).rows;
  const data = [];
  for (const t of relations) data.push({ ...t, ...(await db.query(`select count(*)::int count,md5(coalesce(string_agg((to_jsonb(t)-array['allocation_source_group_id','allocation_request_hash'])::text,E'\\n' order by (to_jsonb(t)-array['allocation_source_group_id','allocation_request_hash'])::text),'')) fingerprint from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0] });
  return { relations, data,
    classes: (await db.query("select c.oid,c.relname,c.relacl::text,c.relowner,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by c.oid")).rows,
    columns: (await db.query("select a.attrelid,a.attnum,a.attacl::text from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by 1,2")).rows,
    policies: (await db.query("select * from pg_policies where schemaname in ('public','private','auth') order by schemaname,tablename,policyname")).rows,
    functions: (await db.query("select p.oid,p.proowner,p.proacl::text,p.prosecdef,p.proconfig,pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','auth') and p.prokind='f' order by p.oid")).rows,
    constraints: (await db.query("select oid,pg_get_constraintdef(oid) definition,convalidated from pg_constraint where connamespace in (select oid from pg_namespace where nspname in ('public','private','auth')) order by oid")).rows,
    triggers: (await db.query("select t.oid,t.tgenabled,pg_get_triggerdef(t.oid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','auth') order by t.oid")).rows,
  };
}

it("preserves populated native and legacy data/security/historical FKs under forward lifecycle installation", async () => {
  const owner = await connect();
  const name = `iip_sqs08a_${randomUUID().replaceAll("-", "")}`;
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
    for (const file of prior) {
      if (file === "20261116000000_generation_bound_publication.sql") await db.query(readFileSync("scripts/question-storage/helpers.sql", "utf8"));
      await db.query("begin"); await db.query(readFileSync(`supabase/migrations/${file}`, "utf8")); await db.query("commit"); }
    await db.query(readFileSync("supabase/seed.sql", "utf8"));
    expect((await db.query("select count(*)::int n from public.attempt_answers")).rows[0].n).toBeGreaterThan(0);
    // Exercise the supported helpers-before-07 order; no helper application grant.
    const helpers = readFileSync("scripts/question-storage/helpers.sql", "utf8");
    const { published, call } = await import("../fixtures/question-storage-lifecycle");
    const native = await published(db);
    const destination = (await db.query("insert into public.quiz_editions(quiz_id,number) select quiz_id,2 from public.quiz_editions where id=$1 returning id", [native.groupId])).rows[0].id;
    await call(db, "begin", { groupId: destination, sourceId: native.revisionId, activeRevisionId: null, operationId: randomUUID() });
    const legacy = await import("../../scripts/question-storage/tool");
    const legacyRevision = (await db.query("select id from public.edition_revisions where status='published' and id<>$1 limit 1", [native.revisionId])).rows[0].id;
    await legacy.copyRevision(db, legacyRevision, 2);
    await legacy.finish(db, await legacy.certify(db, legacyRevision));
    const before = await snapshot(db);
    await db.query("begin"); await db.query(readFileSync(`supabase/migrations/${migrationName}`, "utf8")); await db.query("commit");
    const after = await snapshot(db, before.relations);
    expect(after.data).toEqual(before.data);
    const legacyGroup = (await db.query("select edition_id from public.edition_revisions where id=$1", [legacyRevision])).rows[0].edition_id;
    const logical = (await db.query("select public.preview_quiz_group_deletion($1) result", [legacyGroup])).rows[0].result;
    expect(logical.questionRecords).toBe(Number((await db.query("select count(*) from public.revision_questions q join public.edition_revisions r on r.id=q.revision_id where r.edition_id=$1", [legacyGroup])).rows[0].count));
    expect(logical.physicalVersions).toBeGreaterThan(0);
    expect(after.policies).toEqual(before.policies);
    const changed = new Set(["group_deletion_state", "preview_quiz_group_deletion", "delete_quiz_group", "qs_immutable", "qs_child_guard", "qs_derived_guard", "qs_receipt_guard", "qs_cert_record_guard", "qs_registry_guard", "qs_header_guard", "qs_changed_statement", "qs_pointer_guard", "manage_quiz_edition"]);
    const definitions = (await db.query("select oid,proname from pg_proc")).rows;
    const allowed = new Set(definitions.filter(r => changed.has(r.proname)).map(r => r.oid));
    for (const key of ["classes", "functions", "constraints", "triggers"] as const) {
      const ids = new Set(before[key].map(v => v.oid));
      expect(after[key].filter(v => ids.has(v.oid) && (key !== "functions" || !allowed.has(v.oid))), key)
        .toEqual(before[key].filter(v => key !== "functions" || !allowed.has(v.oid)));
    }
    await db.query("begin");
    await expect(db.query(helpers)).rejects.toMatchObject({ code: "55000" });
    await db.query("rollback");
    expect((await snapshot(db, before.relations)).functions).toEqual(after.functions);
    // The installed legacy parity helpers still work against exact legacy data.
    expect((await db.query("select private.qs_bf_owner() owner")).rows[0].owner).toBe(true);
    const revision = (await db.query("select id from public.edition_revisions where status='published' limit 1")).rows[0].id;
    expect((await db.query("select octet_length(private.qs_bf_digest($1)) n", [revision])).rows[0].n).toBe(32);
    const relids = new Set(before.columns.map(v => `${v.attrelid}:${v.attnum}`));
    expect(after.columns.filter(v => relids.has(`${v.attrelid}:${v.attnum}`))).toEqual(before.columns);
    expect((await db.query("select count(*)::int n from private.revision_storage")).rows[0].n).toBeGreaterThan(0);
    expect((await db.query("select count(*)::int n from private.draft_copy_jobs")).rows[0].n).toBeGreaterThan(0);
  } finally {
    await db?.end();
    if (created) await owner.query(`drop database ${quote(name)}`);
    await owner.end();
  }
}, 60000);
