import { beforeEach, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/teoria/progressi/route";
import { studyOwner } from "@/lib/study/identity";

const { auth, rpc, exists } = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), exists: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/authorization", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/auth/authorization")>(), getCurrentAccount: auth,
}));
vi.mock("@/lib/supabase/grading", () => ({ createGradingClient: () => ({ rpc }) }));
vi.mock("@/lib/theory/lessons", () => ({ theoryRouteExists: exists }));

const origin = "http://localhost:3000";
const url = origin + "/api/teoria/progressi";
const account = { user: { id: "owner", email_confirmed_at: "verified" },
  status: { approval_status: "approved", email_verified: true } };
const headers = { "x-study-owner": studyOwner(account.user.id) };
const read = () => GET(new NextRequest(url, { headers }));
const send = (body: unknown, from = origin) => POST(new NextRequest(url, {
  method: "POST", headers: { ...headers, origin: from, "content-type": "application/json" }, body: JSON.stringify(body),
}));
const input = { slug: "prima", expected: null, state: "review" };
beforeEach(() => {
  auth.mockReset().mockResolvedValue(account);
  rpc.mockReset().mockResolvedValue({ data: { prima: "review" } });
  exists.mockReset().mockResolvedValue(true);
});

it.each(["guest", "pending", "suspended", "rejected", "unverified"])("rejects %s reads and writes", async status => {
  auth.mockResolvedValue(status === "guest" ? null : { ...account, status: {
    email_verified: status !== "unverified", approval_status: status === "unverified" ? "approved" : status } });
  const denied = status === "guest" ? 401 : 403;
  expect((await read()).status).toBe(denied);
  expect((await send(input)).status).toBe(denied);
  expect(rpc).not.toHaveBeenCalled();
});

it("uses the current identity only, validates lesson existence and never caches responses", async () => {
  const snapshot = await read();
  expect(snapshot.headers.get("cache-control")).toContain("no-store");
  expect(await snapshot.json()).toEqual({ prima: "review" });
  expect(rpc).toHaveBeenCalledWith("theory_progress", { target: "owner", lesson: null, expected: null, replacement: null });
  expect((await send(input)).status).toBe(200);
  expect(exists).toHaveBeenCalledWith("prima");
  expect(rpc).toHaveBeenCalledWith("theory_progress", { target: "owner", lesson: "prima", expected: null, replacement: "review" });
  expect((await send({ ...input, expected: "review", state: null })).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("theory_progress", { target: "owner", lesson: "prima", expected: "review", replacement: null });
});

it("rejects bad input, foreign origins, unknown slugs and account switches before invoking the RPC", async () => {
  for (const body of [{ ...input, target: "other" }, { ...input, slug: "../bad" }, { ...input, state: "bad" }, { slug: "prima", state: "studied" }]) {
    expect((await send(body)).status).toBe(400);
  }
  expect((await send(input, "https://example.org")).status).toBe(400);
  expect((await send({ ...input, slug: "a".repeat(1100) })).status).toBe(413);
  exists.mockResolvedValue(false);
  expect((await send(input)).status).toBe(404);
  auth.mockResolvedValue({ ...account, user: { ...account.user, id: "other" } });
  expect((await read()).status).toBe(409);
  expect((await send(input)).status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
});

it("maps stale writes to a conflict and withholds unexpected payloads", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "40001" } }).mockResolvedValueOnce({ data: { prima: "bad" } });
  expect((await send(input)).status).toBe(409);
  expect((await read()).status).toBe(503);
});
