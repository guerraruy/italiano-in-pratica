import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("node:fs", async importOriginal => ({ ...await importOriginal<typeof import("node:fs")>(), appendFileSync: vi.fn() }));
import { appendFileSync } from "node:fs";
import { logCoverageFailure } from "@/lib/admin/coverage";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.mocked(appendFileSync).mockReset(); });
it("records safe module-error diagnostics only in development without changing HTTP behavior", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const detail = { stage: "revision-query", token: "PRIVATE_TOKEN", type: "TypeError", status: 503, shapeError: "getEditionMetadata is not a function" };
  vi.stubEnv("NODE_ENV", "development"); logCoverageFailure(detail);
  expect(consoleError).toHaveBeenCalledWith(JSON.stringify({ operation: "coverage-export", category: "provider-or-validation", stage: "revision-query" }));
  expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/PRIVATE_TOKEN|shapeError|TypeError/);
  expect(appendFileSync).toHaveBeenCalledWith(".next/coverage-export-diagnostics.jsonl", expect.stringContaining('"stage":"revision-query"'), { mode: 0o600 });
  vi.mocked(appendFileSync).mockImplementation(() => { throw Error("unwritable diagnostic location"); });
  expect(() => logCoverageFailure(detail)).not.toThrow();
});
it("does not write development diagnostics in production", () => {
  vi.stubEnv("NODE_ENV", "production"); const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  logCoverageFailure({ stage: "revision-query", detail: { code: "42501" } });
  expect(consoleError).not.toHaveBeenCalled(); expect(appendFileSync).not.toHaveBeenCalled();
});
