import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import type { Client } from "pg";
import { expect } from "vitest";
import { certCall, certify, type Target } from "./question-storage-publication";
import type { openReport } from "./question-storage-acceptance";

const migration = "supabase/migrations/20261116010000_certification_coverage_performance.sql";
type Output = ReturnType<typeof openReport>;

async function footprint(db: Client) {
  return (await db.query(`select
    (select md5(string_agg(pg_get_functiondef(oid),'' order by oid)) from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) and prokind='f' and oid<>'private.qs_cert_slots(uuid,jsonb,integer)'::regprocedure) routines,
    (select md5(string_agg(row(oid,relowner,relacl,relrowsecurity,relforcerowsecurity)::text,'' order by oid)) from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace)) relations,
    (select md5(string_agg(row(oid,pg_get_constraintdef(oid),convalidated)::text,'' order by oid)) from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace)) constraints,
    (select md5(string_agg(to_jsonb(p)::text,'' order by policyname)) from pg_policies p where schemaname in ('public','private')) policies,
    (select row(proowner,proacl,prosecdef,provolatile,proisstrict,proconfig)::text from pg_proc where oid='private.qs_cert_slots(uuid,jsonb,integer)'::regprocedure) attributes,
    (select md5(string_agg(to_jsonb(m)::text,'' order by revision_id,question_id)) from private.revision_question_memberships m) members,
    (select md5(string_agg(to_jsonb(v)::text,'' order by version_id)) from private.question_versions v) versions,
    (select md5(string_agg(to_jsonb(k)::text,'' order by version_id)) from private.question_version_keys k) keys,
    (select md5(string_agg(to_jsonb(r)::text,'' order by id)) from public.edition_revisions r) revisions,
    (select md5(string_agg(to_jsonb(v)::text,'' order by revision_id,generation)) from private.revision_validation v) validations`)).rows;
}

/** Bounded old-plan diagnosis, then explicit fixed-file handoff within one stack. */
export async function diagnoseAndApply(db: Client, target: Target, output: Output) {
  const { report, save } = output;
  // On later fresh replay the correction may already be installed. Always
  // diagnose the immutable original SQL, never label optimized SQL as baseline.
  const source = /create function private\.qs_cert_slots[\s\S]*?as \$\$([\s\S]*?)\$\$;/.exec(
    readFileSync("supabase/migrations/20261116000000_generation_bound_publication.sql", "utf8"))?.[1];
  if (!source) throw new Error("Original coverage SQL not found.");
  const installed = (await db.query("select prosrc from pg_proc where oid='private.qs_cert_slots(uuid,jsonb,integer)'::regprocedure")).rows[0].prosrc as string;
  const originalInstalled = installed.trim() === source.trim();
  const body = source.replace(/\btarget\b/g, "$1::uuid").replace(/\bafter_key\b/g, "$2::jsonb").replace(/\bpage_size\b/g, "$3::integer");
  for (const analyze of [false, true]) {
    const plan = await db.query(`explain (${analyze ? "analyze,buffers," : ""}verbose,settings,format json) ${body}`, [target.revisionId, null, 500]);
    report.plans.push({ name: analyze ? "coverage-original-analyze" : "coverage-original-estimate", questions: 512, context: "original migration SQL body, owner/definer context", plan: plan.rows[0]["QUERY PLAN"] }); save();
  }
  const baseline = `select * from (${body.trim().replace(/;$/, "")}) as original(work_key,candidate_count,required_count)`;
  const beforeRows = (await db.query(baseline, [target.revisionId, null, 500])).rows;
  const beforeTail = (await db.query(baseline, [target.revisionId, JSON.stringify(beforeRows.at(-1).work_key), 500])).rows;
  expect([...beforeRows, ...beforeTail]).toHaveLength(512);
  let digest: Buffer | null = null;
  if (originalInstalled) {
    const started = performance.now();
    expect(await certify(db, target, 500)).toBe("complete");
    report.operations.push({ name: "certification-original-small", questions: 512, ms: performance.now() - started });
    digest = (await db.query("select content_digest from private.revision_summaries where revision_id=$1", [target.revisionId])).rows[0].content_digest as Buffer;
  }
  report.state = "diagnosis-awaiting-patch"; save();
  console.log(`Small original coverage plans ready: ${output.path}`);
  const deadline = performance.now() + 10 * 60_000;
  while (!existsSync(migration)) {
    if (performance.now() > deadline) throw new Error("Reviewed correction handoff exceeded ten minutes.");
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  const before = await footprint(db);
  await db.query("begin");
  try { await db.query(readFileSync(migration, "utf8")); await db.query("commit"); }
  catch (error) { await db.query("rollback"); throw error; }
  expect(await footprint(db)).toEqual(before);
  expect((await db.query("select * from private.qs_cert_slots($1,null,500)", [target.revisionId])).rows).toEqual(beforeRows);
  expect((await db.query("select * from private.qs_cert_slots($1,$2,500)", [target.revisionId, JSON.stringify(beforeRows.at(-1).work_key)])).rows).toEqual(beforeTail);
  const optimizedBody = (await db.query("select prosrc from pg_proc where oid='private.qs_cert_slots(uuid,jsonb,integer)'::regprocedure")).rows[0].prosrc as string;
  const optimizedPlan = await db.query(`explain (analyze,buffers,verbose,settings,format json) ${optimizedBody.replace(/\btarget\b/g, "$1::uuid").replace(/\bafter_key\b/g, "$2::jsonb").replace(/\bpage_size\b/g, "$3::integer")}`, [target.revisionId, null, 500]);
  report.plans.push({ name: "coverage-optimized-small", questions: 512, plan: optimizedPlan.rows[0]["QUERY PLAN"] });
  report.checks.push("Populated forward helper replacement preserves other routines, relation/security/constraint catalogs, function attributes, memberships/versions/keys/revisions/validation rows; old/new ordered 500+12 coverage rows identical.");
  // Ordinary edits invalidate certification; restore the exact header before
  // comparing old/new complete digests. No sealed record is altered directly.
  const title = (await db.query("select title from public.edition_revisions where id=$1", [target.revisionId])).rows[0].title;
  await db.query("update public.edition_revisions set title=$2 where id=$1", [target.revisionId, `${title} — verifica`]);
  await db.query("update public.edition_revisions set title=$2 where id=$1", [target.revisionId, title]);
  target.generation = Number((await db.query("select generation from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0].generation);
  report.state = "running"; save();
  return digest;
}

export async function focusedCertificationRegressions(output: Output) {
  const args = ["run", "test:integration", "--", "tests/integration/question-storage-publication.test.ts", "tests/integration/question-storage-publication-security.test.ts",
    "-t", "checks earlier batches|resumes an interrupted page|certifies mixed paradigms|invalidates an in-progress run|retains all-questions|keeps every private operation|requires a real transaction"];
  const started = performance.now();
  await new Promise<void>((resolve, reject) => {
    const child = spawn("npm", args, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Focused regression time budget exceeded.")); }, 90_000);
    const append = (data: Buffer) => { if (log.length < 2 * 1024 * 1024) log += data.toString(); };
    child.stdout.on("data", append); child.stderr.on("data", append);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", code => {
      clearTimeout(timer); writeFileSync(join(dirname(output.path), "focused-regressions.txt"), log, { mode: 0o600 });
      output.report.operations.push({ name: "focused-regressions", ms: performance.now() - started, exitCode: code }); output.save();
      if (code === 0) resolve(); else reject(new Error("Focused certification regressions failed; inspect private log."));
    });
  });
}

export async function checkPageReplay(db: Client, target: Target) {
  const input = { revisionId: target.revisionId, generation: target.generation, limit: 500 };
  const page = await certCall(db, "page", input);
  const attestation = { ...input, step: page.step, pageHash: page.pageHash, errors: [] };
  await db.query("begin"); await certCall(db, "attest", attestation); await db.query("rollback");
  expect(await certCall(db, "page", input)).toEqual(page);
  await certCall(db, "attest", attestation);
  expect(await certCall(db, "attest", attestation)).toMatchObject({ replayed: true });
}
