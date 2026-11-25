// @vitest-environment node
import { cpSync, mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { FINAL, PREFIX, assertLedger, createManifest } from "../../scripts/question-storage/phased";
// Exercise the original 39-file phase boundaries without accepting later SQL.
// This fixture is synthetic; the current 40-file tree must still be refused.
const root = mkdtempSync(join(tmpdir(), "iip-phase-historical-unit-"));
mkdirSync(join(root, "supabase/migrations"), { recursive: true });
mkdirSync(join(root, "scripts/question-storage"), { recursive: true });
for (const file of readdirSync("supabase/migrations").filter(name => name.slice(0, 14) <= FINAL)) {
  cpSync(join("supabase/migrations", file), join(root, "supabase/migrations", file));
}
cpSync("scripts/question-storage/helpers.sql", join(root, "scripts/question-storage/helpers.sql"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const manifest = createManifest(root, "iip-tests-0123456789ab");
const prefix = manifest.files.filter(f => f.version <= PREFIX).map(f => ({ version: f.version, name: f.name.slice(15, -4), statements: ["synthetic completed migration"] }));

it("rejects a shortened ledger at the boundary before considering a missing middle version", () => {
  expect(() => assertLedger(manifest, prefix.filter((_, i) => i !== 1))).toThrow("Unexpected migration boundary");
});
it("rejects reordered or substituted applied migrations even at the expected count", () => {
  const reordered = [...prefix]; [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  expect(() => assertLedger(manifest, reordered)).toThrow("ordered source prefix");
  expect(() => assertLedger(manifest, prefix.map((r, i) => i ? r : { ...r, version: "19990101000000" }))).toThrow("ordered source prefix");
});
it("rejects a completed-history claim without recorded SQL or the original migration name", () => {
  expect(() => assertLedger(manifest, prefix.map((r, i) => i ? r : { ...r, statements: [] }))).toThrow("ordered source prefix");
  expect(() => assertLedger(manifest, prefix.map((r, i) => i ? r : { ...r, name: "unrecognized" }))).toThrow("ordered source prefix");
});
it("refuses normal or unrecognized project identities without preparing a workdir", () => {
  for (const project of ["italiano-in-pratica", "staging", "production", "iip-tests-unknown"]) expect(() => createManifest(process.cwd(), project)).toThrow("Owned disposable");
  expect(() => createManifest(process.cwd(), "iip-tests-0123456789ab")).toThrow("Unreviewed migration inventory");
});
