/** S-QS-09D OFFLINE authoring/review only. No database or process execution API. */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const nonempty = z.string().trim().min(1);
const lockPath = "scripts/question-storage/local-package-lock.json";
const prefixVersions = ["20261115010000", "20261115020000", "20261115030000", "20261115040000"];
const suffixVersions = ["20261116000000", "20261116010000", "20261116020000", "20261116030000", "20261117000000", "20261117010000", "20261117020000"];
const tools = ["scripts/question-storage/helpers.sql", "scripts/question-storage/tool.ts", "scripts/question-storage/phased.ts",
  "scripts/question-storage/historical-references.ts", "scripts/question-storage/historical-references.sql",
  "scripts/question-storage/local-package.ts", "supabase/config.toml", "package.json", "package-lock.json",
  "docs/question-storage-local-package.md", "docs/question-storage-local-transition-plan.md", "docs/question-storage-local-history-discrepancies.md"];
const lockSchema = z.strictObject({
  format: z.literal("iip-local-review-package-v1"),
  sourceCheckpoint: z.literal("2949e27b00e4e11baefe543c753c5779daf0d162"),
  cli: z.literal("2.122.0"),
  files: z.array(z.strictObject({ path: nonempty, sha256: digest })),
});
type Inventory = z.infer<typeof lockSchema>;
const ledgerSchema = z.array(z.strictObject({ version: z.string(), name: nonempty, statements: z.array(nonempty).min(1) }));
export type Ledger = z.infer<typeof ledgerSchema>;

function readRegular(root: string, path: string) {
  // No package source can escape through a symlink, even at a parent directory.
  let current = root;
  for (const part of path.split("/")) {
    if (!part || part === "." || part === "..") throw Error("Unsafe artifact path.");
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw Error("Symlink artifact refused.");
  }
  if (!lstatSync(current).isFile()) throw Error("Regular artifact required.");
  return readFileSync(current);
}

export function inspectPackage(root: string) {
  const inventory = lockSchema.parse(JSON.parse(readRegular(root, lockPath).toString()));
  const names = readdirSync(join(root, "supabase/migrations")).sort();
  if (names.length !== 39 || names.some(n => !/^\d{14}_[a-z0-9_]+\.sql$/.test(n)) ||
      new Set(names.map(n => n.slice(0, 14))).size !== 39 || names[27].slice(0, 14) !== "20261115000000" ||
      JSON.stringify(names.slice(28).map(n => n.slice(0, 14))) !== JSON.stringify([...prefixVersions, ...suffixVersions])) {
    throw Error("Unreviewed migration inventory.");
  }
  const paths = [...names.map(n => `supabase/migrations/${n}`), ...tools].sort();
  if (JSON.stringify(inventory.files.map(f => f.path)) !== JSON.stringify(paths)) throw Error("Unreviewed artifact inventory.");
  for (const file of inventory.files) if (sha(readRegular(root, file.path)) !== file.sha256) throw Error(`Artifact drift: ${file.path}`);
  return { inventory, packageDigest: sha(JSON.stringify(inventory)), migrations: names };
}

/** Copies review artifacts only. Deliberately NOT a Supabase workdir/config. */
export function preparePackage(root: string, output: string) {
  const checked = inspectPackage(root);
  // Read/verify everything before creating the exclusive output directory.
  const artifacts = checked.inventory.files.map(f => ({ ...f, bytes: readRegular(root, f.path) }));
  for (const f of artifacts) if (sha(f.bytes) !== f.sha256) throw Error("Artifact changed during preparation.");
  mkdirSync(output, { mode: 0o700 }); // Existing output, including partial output, is never overwritten.
  for (const dir of ["review-prefix", "withheld-suffix", "pinned-support"]) mkdirSync(join(output, dir), { mode: 0o700 });
  for (const f of artifacts) {
    const index = checked.migrations.indexOf(f.path.split("/").at(-1)!);
    const path = index >= 0 ? join(output, index < 32 ? "review-prefix" : "withheld-suffix", checked.migrations[index])
      : join(output, "pinned-support", f.path.replaceAll("/", "__"));
    writeFileSync(path, f.bytes, { flag: "wx", mode: 0o600 });
  }
  writeFileSync(join(output, "review-manifest.json"), JSON.stringify({ ...checked, execution: "NO-GO" }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return { packageDigest: checked.packageDigest, execution: "NO-GO" as const };
}

/** Checks structure/order only; authenticity and actual schema require live verification. */
export function inspectLedger(inventory: Inventory, input: unknown, original: unknown) {
  const rows = ledgerSchema.parse(input), initial = ledgerSchema.parse(original);
  const files = inventory.files.filter(f => f.path.startsWith("supabase/migrations/"));
  if (initial.length !== 28 || rows.length < 28 || rows.length > 39) throw Error("Unsupported migration boundary.");
  for (const ledger of [initial, rows]) ledger.forEach((r, i) => {
    const filename = files[i]?.path.split("/").at(-1);
    if (!filename || r.version !== filename.slice(0, 14) || r.name !== filename.slice(15, -4)) throw Error("Unexpected ordered ledger.");
  });
  if (JSON.stringify(rows.slice(0, 28)) !== JSON.stringify(initial)) throw Error("Original ledger changed.");
  return { count: rows.length, ledgerDigest: sha(JSON.stringify(rows)) };
}

const identitySchema = z.strictObject({
  project: z.literal("italiano-in-pratica"),
  repository: z.literal("/Users/ruyguerra/__portfolio/italiano-in-pratica"),
  dockerContext: z.literal("desktop-linux"),
  dockerEndpoint: z.string().regex(/^unix:\/\//),
  container: z.literal("supabase_db_italiano-in-pratica"),
  containerId: z.string().regex(/^[a-f0-9]{64}$/),
  volume: nonempty,
  image: z.literal("public.ecr.aws/supabase/postgres:17.11.0.006"),
  imageDigest: digest,
  systemIdentifier: z.literal("7702122984348205093"),
  database: z.literal("postgres"), sessionUser: z.literal("postgres"), effectiveUser: z.literal("postgres"),
  dbEndpoint: z.literal("127.0.0.1:55322"), apiEndpoint: z.literal("127.0.0.1:55321"),
});
const phases = ["preflight", "prefix", "companions", "certification", "suffix", "references", "post-installation"] as const;
export type LocalPhase = typeof phases[number];
const revisionEvidence = z.strictObject({ revision: z.uuid(), generation: z.string().regex(/^\d+$/), sourceDigest: digest });
const certificateSchema = z.strictObject({
  format: z.literal("italiano-in-pratica/question-storage-parity"), formatVersion: z.literal(1),
  scope: z.strictObject({ kind: z.literal("all") }), complete: z.literal(true), equivalent: z.literal(true),
  revisions: z.number().int().positive(), questions: z.number().int().nonnegative(), mismatchCount: z.literal(0),
  differences: z.array(z.never()).length(0), evidence: z.array(revisionEvidence).min(1),
});
export const phaseChecks = {
  preflight: ["identity-routing", "authentic-history", "09c-preconditions", "schema-boundary", "preservation-baseline", "backup-restored", "writer-fence-drained", "operational-compatibility", "isolated-routing-rehearsal"],
  prefix: ["preflight-reverified", "no-native-schema", "cli-atomicity-deadlines"],
  companions: ["pre07-guards", "publication-receipts-absent", "checkpoint-source-generation", "preservation-unchanged"],
  certification: ["all-retained-revisions", "independent-exact-parity", "locked-finalization", "fresh-ready-registry", "preservation-unchanged"],
  suffix: ["fresh-all-revision-certificate", "ready-registry", "preservation-unchanged", "cli-atomicity-deadlines"],
  references: ["fresh-all-revision-certificate", "membership-version-key-chain", "saved-reference-integrity", "fk-catalog", "validate-before-retire"],
  "post-installation": ["final-schema-security", "rpc-cache-deadlines", "preservation-unchanged", "reference-postconditions", "compatible-app", "native-disabled"],
} as const satisfies Record<LocalPhase, readonly string[]>;

const reviewSchema = z.strictObject({
  phase: z.enum(phases), packageDigest: digest, target: identitySchema, approvedTarget: identitySchema,
  baselineDigest: digest, fenceReceipt: digest, observedAt: z.iso.datetime(),
  ledger: ledgerSchema, originalLedger: ledgerSchema,
  retainedRevisions: z.array(revisionEvidence.extend({ status: z.enum(["draft", "published"]) })).min(1),
  certificate: certificateSchema.nullable(),
  checks: z.record(z.string(), digest), // References to protected, reviewed evidence; never boolean attestations.
  previous: z.strictObject({ phase: z.enum(phases), packageDigest: digest, targetDigest: digest, baselineDigest: digest, fenceReceipt: digest, receiptDigest: digest }).nullable(),
  approval: z.strictObject({ phase: z.enum(phases), packageDigest: digest, targetDigest: digest, baselineDigest: digest, fenceReceipt: digest, ledgerDigest: digest, previousReceipt: digest.nullable(), record: digest }),
});

/** A review checklist validator, NOT a trusted live gate or execution authorization. */
export function reviewPhase(inventory: Inventory, input: unknown, now = Date.now()) {
  const r = reviewSchema.parse(input);
  const packageDigest = sha(JSON.stringify(inventory)), targetDigest = sha(JSON.stringify(r.target));
  if (r.packageDigest !== packageDigest || JSON.stringify(r.target) !== JSON.stringify(r.approvedTarget)) throw Error("Package/target mismatch.");
  const age = now - Date.parse(r.observedAt);
  if (!Number.isFinite(now) || age < 0 || age > 300_000) throw Error("Fresh preflight observation required.");
  const ledger = inspectLedger(inventory, r.ledger, r.originalLedger);
  const i = phases.indexOf(r.phase);
  if (i >= 4) {
    const c = r.certificate;
    const expectedRevisions = r.retainedRevisions.map(({ revision, generation, sourceDigest }) => ({ revision, generation, sourceDigest }))
      .sort((a, b) => a.revision.localeCompare(b.revision));
    if (!c || new Set(expectedRevisions.map(e => e.revision)).size !== expectedRevisions.length ||
      c.revisions !== expectedRevisions.length || c.evidence.length !== c.revisions ||
      JSON.stringify([...c.evidence].sort((a, b) => a.revision.localeCompare(b.revision))) !== JSON.stringify(expectedRevisions)) {
      throw Error("Independent all-retained-revision certificate required.");
    }
  }
  if ((i === 0 && r.previous !== null) || (i > 0 && (!r.previous || r.previous.phase !== phases[i - 1] ||
    r.previous.packageDigest !== packageDigest || r.previous.targetDigest !== targetDigest || r.previous.baselineDigest !== r.baselineDigest || r.previous.fenceReceipt !== r.fenceReceipt))) throw Error("Missing or mismatched previous phase receipt.");
  const expected = { phase: r.phase, packageDigest, targetDigest, baselineDigest: r.baselineDigest, fenceReceipt: r.fenceReceipt,
    ledgerDigest: ledger.ledgerDigest, previousReceipt: r.previous?.receiptDigest ?? null, record: r.approval.record };
  if (JSON.stringify(r.approval) !== JSON.stringify(expected)) throw Error("Explicit bound phase approval required.");
  // Global prerequisites are reverified for every phase, not inherited from a file flag.
  const checks = [...new Set([...phaseChecks.preflight, ...phaseChecks[r.phase]])].sort();
  if (JSON.stringify(Object.keys(r.checks).sort()) !== JSON.stringify(checks)) throw Error("Missing or unexpected evidence checks.");
  if ((i === 0 && ledger.count !== 28) || (i === 1 && (ledger.count < 28 || ledger.count > 32)) ||
      (i >= 2 && i <= 3 && ledger.count !== 32) || (i === 4 && (ledger.count < 32 || ledger.count > 39)) ||
      (i >= 5 && ledger.count !== 39)) throw Error("Wrong phase ledger boundary.");
  return { phase: r.phase, packageDigest, targetDigest, ledger: ledger.count, execution: "NO-GO" as const,
    reason: "Offline review only; verified live gateway and separate execution authorization required." };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [action, output, ...extra] = process.argv.slice(2);
    if (extra.length || (action !== "check" && action !== "prepare") || (action === "prepare" ? !output : !!output)) throw Error("Usage: local-package.ts check | prepare <new-review-directory>");
    const result = action === "check" ? { packageDigest: inspectPackage(process.cwd()).packageDigest, execution: "NO-GO" }
      : preparePackage(process.cwd(), resolve(output));
    console.log(JSON.stringify(result));
  } catch { console.error("LOCAL package refused. Inspect artifacts; installation remains NO-GO."); process.exitCode = 1; }
}
