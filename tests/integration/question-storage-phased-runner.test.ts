import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Client } from "pg";
import { PREFIX, FINAL, backfillPhase, resumePhases, createManifest, assertLedger } from "../../scripts/question-storage/phased";
import { openDisposable, install, copyBatch, captureLegacy } from "../../scripts/question-storage/tool";

let db: Client;
const target = { root: process.cwd(), workdir: process.env.SQS08C_WORKDIR!, project: process.env.SQS08C_PROJECT!, url: process.env.TEST_DATABASE_URL! };
beforeAll(async () => { db = await openDisposable(target.url, target.project); });
afterAll(async () => { await db?.end(); });

it("stops at the exact tracked prefix and denies wrong targets, ledger gaps and out-of-order suffix", async () => {
  const rows = (await db.query("select version,name,statements from supabase_migrations.schema_migrations order by version")).rows;
  const manifest = createManifest(target.root, target.project);
  expect(rows.at(-1).version).toBe(PREFIX); expect(rows.some(r => r.version === FINAL)).toBe(false);
  expect((await db.query("select to_regclass('private.publication_receipts') later")).rows[0].later).toBeNull();
  expect(assertLedger(manifest, rows)).toBe(rows.length);
  expect(() => assertLedger(manifest, rows.filter((_, i) => i !== 1))).toThrow("Unexpected migration boundary");
  expect(() => createManifest(target.root, "italiano-in-pratica")).toThrow("disposable");
  await expect(openDisposable("postgresql://postgres:synthetic@127.0.0.1:55322/postgres", target.project)).rejects.toThrow("monouso");
  await expect(openDisposable("postgresql://postgres:synthetic@db.example.invalid:5432/postgres", target.project)).rejects.toThrow("monouso");
  await expect(resumePhases(target, async () => { throw Error("must not apply suffix"); })).rejects.toThrow();
});

it("resumes after a committed page interruption, independently certifies every legacy reference, and is idempotent", async () => {
  await install(db);
  const original = await captureLegacy(db);
  const revision = (await db.query("select id from public.edition_revisions order by id limit 1")).rows[0].id;
  const digest = (await db.query("select private.qs_bf_digest($1) digest", [revision])).rows[0].digest;
  const first = await copyBatch(db, revision, digest, 1);
  expect(first.processed).toBe(1); // Connection return models a committed page before interruption.
  expect(await captureLegacy(db)).toEqual(original);
  const before = (await db.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1", [revision])).rows[0].n;
  const result = await backfillPhase(target);
  expect(result.revisions).toBeGreaterThan(0); expect(result.questions).toBeGreaterThan(before);
  const versions = (await db.query("select count(*)::int n from private.question_versions")).rows[0].n;
  expect(await backfillPhase(target)).toEqual(result);
  expect((await db.query("select count(*)::int n from private.question_versions")).rows[0].n).toBe(versions);
  expect(await captureLegacy(db)).toEqual(original);
  expect((await db.query("select count(*)::int n from public.attempt_answers a left join private.revision_question_memberships m using(revision_id,question_id) where m.question_id is null")).rows[0].n).toBe(0);
}, 60000);

it("refuses stale certification and source artifacts before invoking the migration CLI", async () => {
  const path = join(target.workdir, "history-phase-evidence.json"), original = readFileSync(path, "utf8");
  let calls = 0;
  try {
    const changed = JSON.parse(original); changed.certificate.evidence[0].revision = randomUUID();
    writeFileSync(path, JSON.stringify(changed));
    await expect(resumePhases(target, async () => { calls++; })).rejects.toThrow("evidence changed");
  } finally { writeFileSync(path, original); }
  expect(calls).toBe(0);
  const manifestPath = join(target.workdir, "history-phase-manifest.json"), saved = readFileSync(manifestPath, "utf8");
  try {
    const changed = JSON.parse(saved); changed.helperHash = "0".repeat(64); writeFileSync(manifestPath, JSON.stringify(changed));
    await expect(backfillPhase(target)).rejects.toThrow("manifest drift");
  } finally { writeFileSync(manifestPath, saved); }
  expect((await db.query("select max(version) v from supabase_migrations.schema_migrations")).rows[0].v).toBe(PREFIX);
});

it("can restart after certified suffix staging is interrupted before the CLI applies anything", async () => {
  await expect(resumePhases(target, async () => { throw Error("synthetic interruption before CLI"); })).rejects.toThrow("synthetic interruption");
  expect((await db.query("select max(version) v from supabase_migrations.schema_migrations")).rows[0].v).toBe(PREFIX);
  // The outer runner reconnects and calls this same operation with the real CLI.
});
