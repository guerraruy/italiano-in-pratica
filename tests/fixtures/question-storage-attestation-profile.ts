import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Client } from "pg";
import { expect } from "vitest";

export const correction = "supabase/migrations/20261117010000_page_attestation_contributions.sql";
export const originalAttest = /create function private\.qs_cert_attest\(input jsonb\)[\s\S]*?end \$\$;/.exec(readFileSync("supabase/migrations/20261116000000_generation_bound_publication.sql", "utf8"))![0];

/** Exact body plus reversible timing insertions; installed only in an owned test DB. */
export function profiledAttest(source: string) {
 const marks: Array<[string, string]> = [];
 let sql = source.replace(/create (?:or replace )?function private.qs_cert_attest/, "create or replace function private.qs_attest_profile");
 const stages = ["entry", "page", "submitted_errors", "reads", "digest", "integrity", "structure", "policy", "inventory", "counter", "checkpoint"];
 const elapsed = "extract(epoch from (clock_timestamp()-profile_clock))*1000";
 const add = (anchor: string, code: string) => {
  expect(sql.split(anchor)).toHaveLength(2);
  const insertion = `\n-- profile-only\n${code}\n-- profile-end\n`;
  sql = sql.replace(anchor, insertion + anchor); marks.push([insertion, ""]);
 };
 const next = (name: string) => `profile_${name}:=profile_${name}+${elapsed}; profile_clock:=clock_timestamp();`;
 add("begin\n actor:=", `profile_start timestamptz; profile_clock timestamptz; ${stages.map(s => `profile_${s} numeric:=0;`).join(" ")}`);
 add(" actor:=private.qs_admin();", "profile_start:=clock_timestamp();profile_clock:=profile_start;");
 add(" page:=private.qs_cert_page", next("entry"));
 add(" for item in select * from jsonb_array_elements(errors)", next("page"));
 add(" select rolling_digest into h", next("submitted_errors"));
 add("   select * into m from", "profile_clock:=clock_timestamp();");
 add("   h:=sha256", next("reads"));
 add("   invalid:=", next("digest"));
 add("   if invalid then", next("integrity"));
 add("   for row in select filter_key", next("structure"));
 add("   for row in select k dimension", next("policy"));
 // Candidate moves inventory/counter to a page-local tail. Baseline has per-row writes.
 if (source.includes("checked_count=checked_count+1")) {
  add("   update private.revision_validation set checked_count=", next("inventory"));
  add("  elsif p.phase='coverage' then", next("counter"));
  add(" update private.revision_validation set rolling_digest=", "profile_clock:=clock_timestamp();");
 } else {
  add("   page_checked:=page_checked+1", next("inventory"));
  add("  elsif p.phase='coverage' then", next("counter"));
  add(" -- Flush page-local inventory", "profile_clock:=clock_timestamp();");
  add(" update private.revision_validation set rolling_digest=", next("inventory"));
  add(" phase_next:=p.phase;", next("counter"));
 }
 const result = " return jsonb_build_object('step',p.step+1,'status',(select status from private.revision_validation where revision_id=target and generation=g and rule_version='question-storage-v1'));";
 add(result, next("checkpoint"));
 const output = result.replace(/;$/, `||jsonb_build_object('profile',jsonb_build_object(${stages.map(s => `'${s}',profile_${s}`).join(",")},'total',extract(epoch from (clock_timestamp()-profile_start))*1000));`);
 sql = sql.replace(result, output);
 // All non-timing bytes must remain exactly the source (apart from function name).
 let restored = sql.replace(output, result);
 for (const [insertion] of marks) restored = restored.replace(insertion, "");
 expect(restored.replace("create or replace function private.qs_attest_profile", "create function private.qs_cert_attest")).toBe(source.replace("create or replace function", "create function"));
 return { sql: `${sql}\nrevoke all on function private.qs_attest_profile(jsonb) from public,anon,authenticated,service_role;`, sha256: createHash("sha256").update(source).digest("hex") };
}

export async function state(db: Client, revision: string) {
 return (await db.query(`select
 (select to_jsonb(v)-array['generation','started_at','completed_at'] from private.revision_validation v where revision_id=$1 order by generation desc limit 1) validation,
 (select to_jsonb(s)-'generation' from private.revision_summaries s where revision_id=$1) summary,
 (select jsonb_agg(to_jsonb(i)-'generation' order by dimension,value collate "C") from private.revision_inventory i where revision_id=$1) inventory,
 (select jsonb_agg(to_jsonb(s)-'generation' order by block_kind,block_key,slot_key) from private.revision_slot_counts s where revision_id=$1) slots,
 (select to_jsonb(p)-'generation' from private.certification_progress p where revision_id=$1 order by generation desc limit 1) progress,
 (select jsonb_agg(to_jsonb(e)-'generation' order by error_number) from private.revision_validation_errors e where revision_id=$1 and generation=(select max(generation) from private.revision_validation where revision_id=$1)) errors,
 (select count(*) from private.certification_pages where revision_id=$1 and generation=(select max(generation) from private.revision_validation where revision_id=$1)) receipts`, [revision])).rows[0];
}
export async function preserved(db: Client) {
 const tables = ["revision_questions", "revision_answer_keys", "attempts", "attempt_answers", "profiles"];
 const data: Record<string, unknown> = {};
 for (const table of tables) data[table] = (await db.query(`select count(*)::text n,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) h from public.${table} t`)).rows;
 return { data, constraints: (await db.query("select oid,pg_get_constraintdef(oid),convalidated from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace) order by oid")).rows };
}
export async function forwardSnapshot(db: Client) {
 const tables = (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') order by 1,2")).rows;
 const data = [];
 for (const t of tables) data.push([t.schemaname,t.tablename,(await db.query(`select count(*)::text n,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) h from "${t.schemaname}"."${t.tablename}" t`)).rows]);
 return { data,
 functions: (await db.query("select oid,proowner,proacl::text,prosecdef,proconfig,provolatile,proisstrict,case when oid<>'private.qs_cert_attest(jsonb)'::regprocedure then pg_get_functiondef(oid) end body from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and prokind='f' order by oid")).rows,
 relations: (await db.query("select oid,relowner,relacl::text,relrowsecurity,relforcerowsecurity from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace) order by oid")).rows,
 policies: (await db.query("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname")).rows,
 constraints: (await db.query("select oid,pg_get_constraintdef(oid),convalidated from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace) order by oid")).rows,
 triggers: (await db.query("select oid,tgenabled,pg_get_triggerdef(oid) from pg_trigger order by oid")).rows };
}
