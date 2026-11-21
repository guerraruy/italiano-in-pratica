/** Disposable-only phased installation. Supabase owns the sole migration ledger. */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Client } from "pg";
import type { Report } from "./tool";
const legacy: typeof import("./tool") = await import(new URL("./tool.ts", import.meta.url).href);
export const PREFIX = "20261115040000";
export const FINAL = "20261117020000";
type File = { name: string; version: string; hash: string };
export type Manifest = { format: "iip-history-phases-v1"; project: string; files: File[]; helperHash: string };
type Target = { root: string; workdir: string; project: string; url: string };
const digest = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const fail = (detail: string): never => { throw Error(`${detail} Stop; retain the owned workdir and inspect its ledger/checkpoints. Do not reset, repair history or reinstall old guards.`); };
function manifestPath(workdir: string) { return join(workdir, "history-phase-manifest.json"); }
function readSource(root: string, name: string) { return readFileSync(join(root, "supabase/migrations", name)); }
export function createManifest(root: string, project: string): Manifest {
  if (!/^iip-tests-[a-f0-9]{12}$/.test(project)) fail("Owned disposable project required.");
  const files = readdirSync(join(root, "supabase/migrations")).filter(n => n.endsWith(".sql")).sort().map(name => {
    if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(name) || !lstatSync(join(root, "supabase/migrations", name)).isFile()) fail("Unexpected migration file.");
    return { name, version: name.slice(0, 14), hash: digest(readSource(root, name)) };
  });
  if (new Set(files.map(f => f.version)).size !== files.length || !files.some(f => f.version === PREFIX) || files.at(-1)?.version !== FINAL) fail("Unreviewed migration inventory.");
  return { format: "iip-history-phases-v1", project, files, helperHash: digest(readFileSync(join(root, "scripts/question-storage/helpers.sql"))) };
}
export function assertLedger(manifest: Manifest, rows: Array<{ version: string; name: string; statements: unknown }>) {
  const prefixCount = manifest.files.filter(f => f.version <= PREFIX).length;
  if (rows.length < prefixCount || rows.length > manifest.files.length) fail("Unexpected migration boundary.");
  rows.forEach((row, i) => {
    const file = manifest.files[i];
    if (row.version !== file.version || row.name !== file.name.slice(15, -4) || !Array.isArray(row.statements) || row.statements.length === 0) fail("Migration ledger is not a complete ordered source prefix.");
  });
  return rows.length;
}
/** Artifact manifest only, never a second applied-migration/progress ledger. */
export function stagePrefix(root: string, workdir: string, project: string) {
  const manifest = createManifest(root, project), path = manifestPath(workdir);
  if (existsSync(path)) fail("Refusing to overwrite a phase manifest.");
  mkdirSync(join(workdir, "supabase/migrations"));
  for (const file of manifest.files.filter(f => f.version <= PREFIX)) writeFileSync(join(workdir, "supabase/migrations", file.name), readSource(root, file.name), { flag: "wx" });
  writeFileSync(path, JSON.stringify(manifest), { flag: "wx", mode: 0o600 });
}
function verifyManifest(target: Target) {
  const expected = createManifest(target.root, target.project);
  const saved = JSON.parse(readFileSync(manifestPath(target.workdir), "utf8")) as Manifest;
  if (JSON.stringify(saved) !== JSON.stringify(expected)) fail("Source/helper manifest drift.");
  const config = readFileSync(join(target.workdir, "supabase/config.toml"), "utf8");
  if (!config.includes(`project_id = "${target.project}"`) || !config.includes("port = 55422")) fail("Workdir target mismatch.");
  for (const name of readdirSync(join(target.workdir, "supabase/migrations"))) {
    const file = saved.files.find(f => f.name === name);
    if (!file || digest(readFileSync(join(target.workdir, "supabase/migrations", name))) !== file.hash) fail("Staged migration drift.");
  }
  for (const file of saved.files.filter(f => f.version <= PREFIX)) if (!existsSync(join(target.workdir, "supabase/migrations", file.name))) fail("Incomplete staged prefix.");
  return saved;
}
async function ledger(db: Client) {
  return (await db.query("select version,name,statements from supabase_migrations.schema_migrations order by version")).rows;
}
async function owned<T>(target: Target, work: (db: Client, manifest: Manifest) => Promise<T>) {
  const manifest = verifyManifest(target);
  // Existing endpoint, Docker label/binding, synthetic marker and owner checks.
  const db = await legacy.openDisposable(target.url, target.project);
  try {
    if (!(await db.query("select pg_try_advisory_lock(8108,3) locked")).rows[0].locked) fail("Another phased operator is active.");
    return await work(db, manifest);
  } finally { await db.end(); }
}
async function readyCertificate(db: Client): Promise<Report> {
  const report = await legacy.certify(db);
  if (!report.complete || !report.equivalent || report.mismatchCount || report.scope.kind !== "all") fail("Independent all-revision parity is incomplete.");
  for (const e of report.evidence) {
    const row = (await db.query(`select backend,state,generation::text,encode(source_digest,'hex') source,
      verified_digest=source_digest verified,verified_at is not null attested,verified_count
      from private.revision_storage where revision_id=$1`, [e.revision])).rows[0];
    if (!row || row.backend !== "legacy" || row.state !== "ready" || row.generation !== e.generation || row.source !== e.sourceDigest || !row.verified || !row.attested) fail("Unfinalized or stale backfill.");
  }
  return report;
}
/** Can be resumed at the same prefix after an interrupted page. No suffix DDL. */
export async function backfillPhase(target: Target) {
  return owned(target, async (db, manifest) => {
    const applied = await ledger(db);
    if (assertLedger(manifest, applied) !== manifest.files.filter(f => f.version <= PREFIX).length) fail("Backfill is only authorized before S-QS-07.");
    if ((await db.query("select to_regclass('private.publication_receipts') present")).rows[0].present) fail("Later publication guards already exist.");
    await legacy.install(db); // Original artifact, including its own owner checks/refusal.
    const baseline = await legacy.captureLegacy(db), path = join(target.workdir, "history-phase-baseline.json");
    if (existsSync(path)) {
      if (JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) !== JSON.stringify(baseline)) fail("Original baseline drift during restart.");
    } else legacy.writeReport(path, baseline);
    for (const { id } of (await db.query("select id from public.edition_revisions order by id")).rows) await legacy.copyRevision(db, id, 2);
    const report = await legacy.certify(db);
    if (!report.complete || !report.equivalent || report.mismatchCount) fail("Backfill certification failed; suffix remains unstaged.");
    await legacy.finish(db, report);
    const certificate = await readyCertificate(db), after = await legacy.captureLegacy(db);
    if (JSON.stringify(after) !== JSON.stringify(baseline) || JSON.stringify(await ledger(db)) !== JSON.stringify(applied)) fail("Backfill changed original rows/security/ledger.");
    const evidence = { manifestHash: digest(JSON.stringify(manifest)), certificate, baseline };
    const evidencePath = join(target.workdir, "history-phase-evidence.json");
    if (existsSync(evidencePath)) {
      const previous = JSON.parse(readFileSync(evidencePath, "utf8"));
      if (JSON.stringify(previous) !== JSON.stringify(evidence)) fail("Committed certification evidence drift.");
    } else legacy.writeReport(evidencePath, evidence);
    return { revisions: certificate.revisions, questions: certificate.questions };
  });
}
async function originalRows(db: Client, baseline: Awaited<ReturnType<typeof legacy.captureLegacy>>) {
  const results = [];
  const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
  for (const table of baseline.data) {
    const hash = createHash("sha256"); let count = BigInt(0);
    await db.query("begin read only");
    try {
      await db.query(`declare phase_rows no scroll cursor for select to_jsonb(t)::text row from ${quote(table.schemaname)}.${quote(table.tablename)} t order by to_jsonb(t)::text collate "C"`);
      for (;;) { const rows = (await db.query("fetch 1 from phase_rows")).rows; if (!rows.length) break; hash.update(rows[0].row).update("\n"); count++; }
      await db.query("commit");
    } catch (error) { await db.query("rollback"); throw error; }
    results.push({ ...table, count: count.toString(), digest: hash.digest("hex") });
  }
  return results;
}
export async function resumePhases(target: Target, migrate: () => Promise<unknown>) {
  return owned(target, async (db, manifest) => {
    const prior = await ledger(db); assertLedger(manifest, prior);
    const evidence = JSON.parse(readFileSync(join(target.workdir, "history-phase-evidence.json"), "utf8"));
    const certificate = await readyCertificate(db);
    if (evidence.manifestHash !== digest(JSON.stringify(manifest)) || JSON.stringify(evidence.certificate) !== JSON.stringify(certificate)
      || JSON.stringify(await originalRows(db, evidence.baseline)) !== JSON.stringify(evidence.baseline.data)) fail("Certification/source evidence changed; continuation refused.");
    // Only now expose the suffix to the standard CLI; it alone writes its ledger.
    for (const file of manifest.files) {
      const path = join(target.workdir, "supabase/migrations", file.name);
      if (!existsSync(path)) writeFileSync(path, readSource(target.root, file.name), { flag: "wx" });
    }
    if (prior.length !== manifest.files.length) await migrate();
    const final = await ledger(db);
    if (assertLedger(manifest, final) !== manifest.files.length || JSON.stringify(final.slice(0, prior.length)) !== JSON.stringify(prior)) fail("Incomplete or altered migration ledger after resume.");
    if (JSON.stringify(await readyCertificate(db)) !== JSON.stringify(certificate)
      || JSON.stringify(await originalRows(db, evidence.baseline)) !== JSON.stringify(evidence.baseline.data)) fail("Forward migration changed original content/history/accounts.");
    for (const name of ["qs_child_guard", "qs_registry_guard", "qs_header_guard", "qs_pointer_guard", "qs_immutable", "qs_changed_statement"]) {
      let expected: string | undefined;
      for (const file of manifest.files) {
        const match = readSource(target.root, file.name).toString().match(new RegExp(`create (?:or replace )?function private\\.${name}\\([\\s\\S]*?\\bas\\s+\\$\\$([\\s\\S]*?)\\$\\$`, "i"));
        if (match) expected = match[1];
      }
      const actual = (await db.query("select prosrc,prosecdef,proconfig from pg_proc where oid=$1::regprocedure", [`private.${name}()`])).rows[0];
      if (!expected || actual?.prosrc !== expected || !actual.prosecdef || !actual.proconfig.includes('search_path=""')) fail(`Effective ${name} does not match committed forward guards.`);
    }
    const forbidden = (await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='private' and p.proname like 'qs_bf_%' and
      (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))`)).rows[0].n;
    if (forbidden) fail("Migration helpers acquired API-role EXECUTE.");
    return { migrations: final.length, revisions: certificate.revisions, questions: certificate.questions };
  });
}
