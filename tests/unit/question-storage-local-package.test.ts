// @vitest-environment node
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, expect, it } from "vitest";
import { inspectLedger, inspectPackage, phaseChecks, preparePackage, reviewPhase, type LocalPhase } from "../../scripts/question-storage/local-package";

// This is the historical 39-migration offline checker, not the current release
// package. Build an explicitly synthetic fixture so later migrations/dependency
// locks cannot turn test collection into a false operational approval.
const sourceRoot = process.cwd();
const root = mkdtempSync(join(tmpdir(), "iip-09d-historical-unit-"));
const inventory = JSON.parse(readFileSync(join(sourceRoot, "scripts/question-storage/local-package-lock.json"), "utf8")) as {
  files: Array<{ path: string; sha256: string }>;
};
for (const file of inventory.files) {
  mkdirSync(dirname(join(root, file.path)), { recursive: true });
  cpSync(join(sourceRoot, file.path), join(root, file.path));
  file.sha256 = createHash("sha256").update(readFileSync(join(root, file.path))).digest("hex");
}
writeFileSync(join(root, "scripts/question-storage/local-package-lock.json"), JSON.stringify(inventory));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const checked = inspectPackage(root);
const h = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const hash = "a".repeat(64);
const identity = {
  project: "italiano-in-pratica", repository: "/Users/ruyguerra/__portfolio/italiano-in-pratica", dockerContext: "desktop-linux",
  dockerEndpoint: "unix:///synthetic-test-socket", container: "supabase_db_italiano-in-pratica", containerId: "1".repeat(64), volume: "synthetic-volume",
  image: "public.ecr.aws/supabase/postgres:17.11.0.006", imageDigest: hash, systemIdentifier: "7702122984348205093",
  database: "postgres", sessionUser: "postgres", effectiveUser: "postgres", dbEndpoint: "127.0.0.1:55322", apiEndpoint: "127.0.0.1:55321",
};
const phases = Object.keys(phaseChecks) as LocalPhase[];
const ledger = checked.migrations.map(name => ({ version: name.slice(0, 14), name: name.slice(15, -4), statements: ["synthetic unit-test ledger; not operational evidence"] }));
const now = Date.parse("2026-11-22T12:00:00Z");
function review(phase: LocalPhase) {
  const i = phases.indexOf(phase), count = i < 2 ? 28 : i < 5 ? 32 : 39;
  const rows = ledger.slice(0, count);
  const previous = i ? { phase: phases[i - 1], packageDigest: checked.packageDigest, targetDigest: h(identity), baselineDigest: hash, fenceReceipt: hash, receiptDigest: hash } : null;
  return {
    phase, packageDigest: checked.packageDigest, target: { ...identity }, approvedTarget: { ...identity }, baselineDigest: hash, fenceReceipt: hash,
    observedAt: new Date(now).toISOString(), ledger: rows, originalLedger: ledger.slice(0, 28),
    retainedRevisions: [{ revision: "10000000-0000-4000-8000-000000000001", generation: "1", sourceDigest: hash, status: "draft" }],
    certificate: { format: "italiano-in-pratica/question-storage-parity", formatVersion: 1, scope: { kind: "all" }, complete: true, equivalent: true,
      revisions: 1, questions: 1, mismatchCount: 0, differences: [], evidence: [{ revision: "10000000-0000-4000-8000-000000000001", generation: "1", sourceDigest: hash }] },
    checks: Object.fromEntries([...new Set([...phaseChecks.preflight, ...phaseChecks[phase]])].map(k => [k, hash])), previous,
    approval: { phase, packageDigest: checked.packageDigest, targetDigest: h(identity), baselineDigest: hash, fenceReceipt: hash, ledgerDigest: h(rows), previousReceipt: previous?.receiptDigest ?? null, record: hash },
  };
}
const scratch: string[] = [];
function temporary() { const path = mkdtempSync(join(tmpdir(), "iip-09d-unit-")); scratch.push(path); return path; }
afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }); });

it("pins the synthetic historical 39-migration fixture and refuses the current release tree", () => {
  expect(() => inspectPackage(sourceRoot)).toThrow("Unreviewed migration inventory");
  expect(checked.inventory.cli).toBe("2.122.0");
  expect(checked.migrations).toHaveLength(39);
  expect(checked.migrations[31]).toMatch(/^20261115040000_/);
  expect(checked.migrations[38]).toMatch(/^20261117020000_/);
});
it("prepares byte-exact private review directories, without a runnable Supabase workdir", () => {
  const out = join(temporary(), "review");
  expect(preparePackage(root, out).execution).toBe("NO-GO");
  expect(readdirSync(join(out, "review-prefix"))).toEqual(checked.migrations.slice(0, 32));
  expect(readdirSync(join(out, "withheld-suffix"))).toEqual(checked.migrations.slice(32));
  for (const [i, name] of checked.migrations.entries()) expect(readFileSync(join(out, i < 32 ? "review-prefix" : "withheld-suffix", name)))
    .toEqual(readFileSync(join(root, "supabase/migrations", name)));
  expect(readdirSync(out)).not.toContain("supabase");
  expect(statSync(out).mode & 0o777).toBe(0o700);
  expect(statSync(join(out, "review-manifest.json")).mode & 0o777).toBe(0o600);
  expect(() => preparePackage(root, out)).toThrow();
});
it("refuses drift before producing any package", () => {
  const copy = temporary();
  for (const path of [...checked.inventory.files.map(f => f.path), "scripts/question-storage/local-package-lock.json"]) {
    mkdirSync(dirname(join(copy, path)), { recursive: true }); cpSync(join(root, path), join(copy, path));
  }
  writeFileSync(join(copy, "supabase/migrations", checked.migrations[28]), "unreviewed SQL");
  expect(() => preparePackage(copy, join(copy, "output"))).toThrow("Artifact drift");
  expect(readdirSync(copy)).not.toContain("output");
  writeFileSync(join(copy, "supabase/migrations/20261118000000_unapproved.sql"), "extra");
  expect(() => inspectPackage(copy)).toThrow("Unreviewed migration inventory");
});
it("accepts only an ordered supported ledger and preserves authentic initial statement arrays", () => {
  expect(inspectLedger(checked.inventory, ledger.slice(0, 28), ledger.slice(0, 28)).count).toBe(28);
  for (const rows of [ledger.slice(0, 27), [...ledger, ledger[0]], [ledger[1], ledger[0], ...ledger.slice(2)],
    ledger.map((r, i) => i ? r : { ...r, statements: [] }), ledger.map((r, i) => i ? r : { ...r, name: "substituted" })]) {
    expect(() => inspectLedger(checked.inventory, rows, ledger.slice(0, 28))).toThrow();
  }
  const changed = structuredClone(ledger); changed[0].statements = ["changed ledger"];
  expect(() => inspectLedger(checked.inventory, changed, ledger.slice(0, 28))).toThrow("Original ledger changed");
});
it.each(phases)("keeps %s non-executable even with a structurally complete synthetic review", phase => {
  expect(reviewPhase(checked.inventory, review(phase), now).execution).toBe("NO-GO");
});
it.each(["project", "repository", "dockerContext", "dockerEndpoint", "systemIdentifier", "dbEndpoint", "apiEndpoint", "sessionUser", "effectiveUser"] as const)
  ("rejects unsafe target %s", key => {
    const r = review("prefix"); r.target[key] = "production-or-unknown";
    expect(() => reviewPhase(checked.inventory, r, now)).toThrow();
  });
it("rejects unapproved container/volume drift even on expected loopback ports", () => {
  for (const key of ["containerId", "volume", "imageDigest"] as const) {
    const r = review("prefix"); r.target[key] = key === "volume" ? "other-volume" : "b".repeat(64);
    expect(() => reviewPhase(checked.inventory, r, now)).toThrow("Package/target mismatch");
  }
});
it("requires fresh observations, exact phase approvals, receipt chain and continuous fence/baseline binding", () => {
  for (const mutate of [
    (r: ReturnType<typeof review>) => { r.observedAt = new Date(now - 300_001).toISOString(); },
    (r: ReturnType<typeof review>) => { r.observedAt = new Date(now + 1).toISOString(); },
    (r: ReturnType<typeof review>) => { r.approval.phase = "suffix"; },
    (r: ReturnType<typeof review>) => { r.previous = null; },
    (r: ReturnType<typeof review>) => { r.previous!.phase = "post-installation"; },
    (r: ReturnType<typeof review>) => { r.previous!.fenceReceipt = "b".repeat(64); },
    (r: ReturnType<typeof review>) => { r.previous!.baselineDigest = "b".repeat(64); },
    (r: ReturnType<typeof review>) => { r.approval.ledgerDigest = "b".repeat(64); },
  ]) { const r = review("prefix"); mutate(r); expect(() => reviewPhase(checked.inventory, r, now)).toThrow(); }
  const r = review("prefix"); Reflect.deleteProperty(r, "approval");
  expect(() => reviewPhase(checked.inventory, r, now)).toThrow();
});
it("requires every global prerequisite on every phase, plus all-revision certification before suffix", () => {
  for (const phase of phases) for (const key of Object.keys(review(phase).checks)) {
    const r = review(phase); delete r.checks[key];
    expect(() => reviewPhase(checked.inventory, r, now)).toThrow("evidence checks");
  }
});
it("rejects skipped boundaries, count-only certificates, boolean gates, extra operations and native activation", () => {
  const r = review("companions"); r.ledger = ledger;
  r.approval.ledgerDigest = h(r.ledger);
  expect(() => reviewPhase(checked.inventory, r, now)).toThrow("Wrong phase ledger boundary");
  expect(() => reviewPhase(checked.inventory, { ...review("suffix"), checks: { questions: 23936 } }, now)).toThrow();
  expect(() => reviewPhase(checked.inventory, { ...review("prefix"), execute: true }, now)).toThrow();
  expect(() => reviewPhase(checked.inventory, { ...review("prefix"), phase: "native-activation" }, now)).toThrow();
});
it("rejects missing/failed/partial/stale certification even when question counts match", () => {
  const r = review("suffix");
  for (const certificate of [null, { questions: 1 }, { ...r.certificate, complete: false }, { ...r.certificate, equivalent: false },
    { ...r.certificate, scope: { kind: "revision" } }, { ...r.certificate, mismatchCount: 1 },
    { ...r.certificate, evidence: [{ ...r.certificate.evidence[0], generation: "2" }] },
    { ...r.certificate, revisions: 2, evidence: [...r.certificate.evidence, ...r.certificate.evidence] }]) {
    expect(() => reviewPhase(checked.inventory, { ...r, certificate }, now)).toThrow();
  }
  expect(() => reviewPhase(checked.inventory, { ...r, retainedRevisions: [...r.retainedRevisions, ...r.retainedRevisions] }, now)).toThrow();
});
