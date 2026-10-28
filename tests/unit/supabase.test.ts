import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { browserFactory, serverFactory, cookieStore } = vi.hoisted(() => ({
  browserFactory: vi.fn(() => ({ kind: "browser" })),
  serverFactory: vi.fn(() => ({ kind: "server" })),
  cookieStore: { getAll: vi.fn(() => [{ name: "test", value: "cookie" }]), set: vi.fn() },
}));
vi.mock("@supabase/ssr", () => ({ createBrowserClient: browserFactory, createServerClient: serverFactory }));
vi.mock("next/headers", () => ({ cookies: async () => cookieStore }));

import { createClient as createBrowserClient } from "@/lib/supabase/browser";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { validateQuizJson } from "@/lib/validation/import-schema";

afterEach(() => vi.unstubAllEnvs());
function config() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-test-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "private-canary-never-use");
}

describe("Supabase infrastructure", () => {
  it("fails lazily with a safe Italian error when public configuration is missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(getSupabasePublicConfig).toThrow("Configurazione del servizio non disponibile.");
  });

  it("creates the browser client using only the public key", () => {
    config();
    expect(createBrowserClient()).toEqual({ kind: "browser" });
    expect(browserFactory).toHaveBeenCalledWith("http://127.0.0.1:55321", "public-test-key");
  });

  it("creates request-scoped server clients with the request cookie adapter", async () => {
    config();
    await createServerClient();
    await createServerClient();
    expect(serverFactory).toHaveBeenCalledTimes(2);
    // The mock's inferred signature is intentionally narrower than the SDK.
    const [endpoint, key, options] = (serverFactory.mock.calls as unknown as [string, string, {
      cookies: { getAll: () => unknown; setAll: (values: { name: string; value: string; options: object }[]) => void };
    }][])[0];
    expect([endpoint, key]).toEqual(["http://127.0.0.1:55321", "public-test-key"]);
    expect(options.cookies.getAll()).toEqual([{ name: "test", value: "cookie" }]);
    options.cookies.setAll([{ name: "new", value: "value", options: { httpOnly: true } }]);
    expect(cookieStore.set).toHaveBeenCalledWith("new", "value", { httpOnly: true });
  });

  it.each([1, 2])("validates synthetic edition %i as a complete expanded v1 pool", (n) => {
    const raw = readFileSync(`tests/fixtures/database/edition-${n}.json`, "utf8");
    const result = validateQuizJson(raw, { mode: "publish" });
    expect(result).toMatchObject({ success: true, warnings: [] });
    if (!result.success) throw new Error("Invalid local fixture");
    expect(result.data.questions).toHaveLength(n === 1 ? 30 : 40);
  });
});
