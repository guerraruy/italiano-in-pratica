import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { inspectBrowserArtifacts } from "../../scripts/security-assets.mjs";
import { insertSecurityContent } from "../fixtures/security-content.mjs";
import { Client } from "pg";
const roots: string[] = [];
function build() {
  const root = mkdtempSync(resolve(tmpdir(), "iip-security-assets-")); roots.push(root);
  mkdirSync(resolve(root, ".next/static/chunks"), { recursive: true });
  writeFileSync(resolve(root, ".next/static/chunks/app.js"), "browser-safe");
  return root;
}
afterEach(() => { vi.unstubAllEnvs(); for (const root of roots.splice(0)) rmSync(root, { recursive: true }); });
it("security scanner fails closed without a production browser build", () => {
  const root = build(); rmSync(resolve(root, ".next/static"), { recursive: true });
  expect(() => inspectBrowserArtifacts([], root)).toThrow("Production browser build missing");
});
it.each(["raw", "base64", "url", "json"])("security scanner detects %s protected content in served artifacts without printing it", encoding => {
  const root = build(), marker = 'private sentinel "accento è"';
  const value = encoding === "base64" ? Buffer.from(marker).toString("base64") : encoding === "url" ? encodeURIComponent(marker) : encoding === "json" ? JSON.stringify(marker).slice(1, -1) : marker;
  writeFileSync(resolve(root, ".next/static/chunks/app.js"), value);
  expect(() => inspectBrowserArtifacts([marker], root)).toThrow("Protected value in browser artifact: .next/static/chunks/app.js");
});
it("security scanner checks current private environment values and privileged JWTs", () => {
  const root = build(), path = resolve(root, ".next/static/chunks/app.js");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-private-credential");
  writeFileSync(path, "synthetic-private-credential"); expect(() => inspectBrowserArtifacts([], root)).toThrow("Protected value");
  writeFileSync(path, `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.syntheticSignature`);
  expect(() => inspectBrowserArtifacts([], root)).toThrow("Privileged JWT");
});
it("security scanner distinguishes public configuration, server code and browser-serving files", () => {
  const root = build();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-anonymous-key");
  writeFileSync(resolve(root, ".next/static/chunks/app.js"), "public-anonymous-key correctOptionId acceptedAnswers");
  mkdirSync(resolve(root, ".next/server/app"), { recursive: true });
  writeFileSync(resolve(root, ".next/server/app/private.js"), "revision_answer_keys private-marker");
  expect(inspectBrowserArtifacts(["private-marker"], root)).toEqual({ files: 1 });
  writeFileSync(resolve(root, ".next/server/app/page.html"), "private-marker");
  expect(() => inspectBrowserArtifacts(["private-marker"], root)).toThrow("page.html");
});
it("security scanner uses the markers committed before compilation and rejects malformed configuration", () => {
  const root = build();
  vi.stubEnv("IIP_SECURITY_BUILD_MARKERS", JSON.stringify(["private-build-probe"]));
  writeFileSync(resolve(root, ".next/static/chunks/app.js"), "private-build-probe");
  expect(() => inspectBrowserArtifacts([], root)).toThrow("Protected value");
  vi.stubEnv("IIP_SECURITY_BUILD_MARKERS", JSON.stringify({ marker: "invalid" }));
  expect(() => inspectBrowserArtifacts([], root)).toThrow("Invalid security build markers");
});
it("security build fixtures refuse the everyday database before any query", async () => {
  const db = new Client({ connectionString: "postgresql://postgres:postgres@127.0.0.1:55322/postgres" });
  const query = vi.spyOn(db, "query");
  await expect(insertSecurityContent(db)).rejects.toThrow("Disposable security fixture database required");
  expect(query).not.toHaveBeenCalled();
});
it.each([".next/static/chunks/nested/data.js", "public/nested/data.json", ".next/server/app/nested/page.html", ".next/server/app/nested/page.rsc"])("security scanner detects protected learner content in nested %s", path => {
  const root = build(), marker = "synthetic-private-learner-record";
  mkdirSync(resolve(root, dirname(path)), { recursive: true });
  writeFileSync(resolve(root, path), marker);
  expect(() => inspectBrowserArtifacts([marker], root)).toThrow(`Protected value in browser artifact: ${path}`);
});
