import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ exists: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/theory/lessons", () => ({ theoryRouteExists: mocks.exists }));
vi.mock("@/lib/supabase/config", () => ({ getSupabasePublicConfig: () => ({ url: "http://127.0.0.1:55421", key: "synthetic-public-key" }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (values: { name: string; value: string; options: { httpOnly: boolean } }[], headers: Record<string, string>) => void } }) => ({
  auth: { getUser: async () => { mocks.refresh(); options.cookies.setAll([{ name: "test-session", value: "rotated", options: { httpOnly: true } }], {}); } },
}) }));
import { proxy } from "@/proxy";

it("returns a true 404 before streaming while preserving session refresh and private caching", async () => {
  mocks.exists.mockResolvedValueOnce(false);
  const response = await proxy(new NextRequest("http://localhost:3100/teoria/missing"));
  expect(response.status).toBe(404); expect(response.headers.get("x-middleware-rewrite")).toBe("http://localhost:3100/_not-found");
  expect(response.cookies.get("test-session")?.value).toBe("rotated"); expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toContain("Cookie"); expect(mocks.refresh).toHaveBeenCalledOnce();
});
it("keeps existing lessons public and does not inspect other routes", async () => {
  mocks.exists.mockResolvedValueOnce(true);
  expect((await proxy(new NextRequest("http://127.0.0.1:3100/teoria/lesson"))).headers.get("x-middleware-rewrite")).toBeNull();
  expect(mocks.exists).toHaveBeenCalledWith("lesson"); mocks.exists.mockClear();
  expect((await proxy(new NextRequest("http://127.0.0.1:3100/"))).status).toBe(200); expect(mocks.exists).not.toHaveBeenCalled();
});
it("leaves filesystem outages to the Italian page boundary without exposing technical details", async () => {
  mocks.exists.mockRejectedValueOnce(new Error("PRIVATE_FILESYSTEM_DETAIL"));
  const response = await proxy(new NextRequest("http://127.0.0.1:3100/teoria/lesson"));
  expect(response.headers.get("x-middleware-rewrite")).toBeNull(); expect(await response.text()).not.toContain("PRIVATE_FILESYSTEM_DETAIL");
});
