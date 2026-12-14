import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
vi.unmock("@/lib/abuse/limits");
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn(), account: vi.fn() }));
vi.mock("@/lib/supabase/grading", () => ({ createGradingClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.account }) }));
import { bucketHash, localQuotaMode, requestIdentity } from "@/lib/abuse/identity";
import { abuseLimits } from "@/lib/abuse/config";
import { guardAbuse, guardAttempt } from "@/lib/abuse/limits";
import { readLoginInput } from "@/lib/auth/http";
import { boundedReader, RequestInputError } from "@/lib/abuse/body";
import { POST as adminImport } from "@/app/api/admin/import/route";
const env = { VERCEL: "1" };
const req = (cookie = "") => new NextRequest("http://localhost/api/test", { headers: { "x-vercel-forwarded-for": "192.0.2.1", cookie } });
beforeEach(() => {
  mocks.rpc.mockClear();
  vi.stubEnv("ATTEMPT_SIGNING_SECRET", "a".repeat(64)); vi.stubEnv("VERCEL", "1");
  mocks.rpc.mockImplementation(() => ({ abortSignal: () => Promise.resolve({ data: [{ allowed: true, retry_after: 0 }], error: null }) }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
describe("abuse-controls identity and fail-closed policy", () => {
  it("ignores all arbitrary forwarding headers outside Vercel", () => {
    expect(requestIdentity(new Headers({ "x-forwarded-for": "192.0.2.1", "x-real-ip": "192.0.2.2", "x-vercel-forwarded-for": "192.0.2.3" }), {})).toBe("unresolved");
  });
  it("ignores forged X-Forwarded-For even on Vercel", () => {
    expect(requestIdentity(new Headers({ "x-forwarded-for": "192.0.2.2", "x-vercel-forwarded-for": "192.0.2.1" }), env)).toBe("192.0.2.1");
  });
  it.each(["", "garbage", "192.0.2.1, 192.0.2.2", "192.0.2.1:80", "[::1]", "fe80::1%en0"])("uses conservative fallback for missing/malformed IP: %s", value => {
    expect(requestIdentity(new Headers({ "x-vercel-forwarded-for": value }), env)).toBe("unresolved");
  });
  it("canonicalizes IPv6 and prevents privacy-address rotation within /64", () => {
    for (const ip of ["2001:db8:0:1::1", "2001:0db8:0000:0001::ffff"]) expect(requestIdentity(new Headers({ "x-vercel-forwarded-for": ip }), env)).toBe("2001:0db8:0000:0001::/64");
    expect(requestIdentity(new Headers({ "x-vercel-forwarded-for": "::ffff:192.0.2.1" }), env)).toBe("192.0.2.1");
  });
  const development = { IIP_ABUSE_LOCAL_MODE: "development", NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" };
  const isolated = { IIP_ABUSE_LOCAL_MODE: "isolated-test", NODE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55421", TEST_SUPABASE_URL: "http://127.0.0.1:55421",
    TEST_DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:55422/postgres",
    TEST_SUPABASE_PUBLISHABLE_KEY: "public-test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test",
    TEST_SUPABASE_SERVICE_ROLE_KEY: "private-test", SUPABASE_SERVICE_ROLE_KEY: "private-test", ATTEMPT_SIGNING_SECRET: "a".repeat(64) };
  it("requires explicit development opt-in and never enables it for production or an ambiguous backend", () => {
    expect(localQuotaMode(development)).toBe(true);
    expect(localQuotaMode({ ...development, IIP_ABUSE_LOCAL_MODE: undefined })).toBe(false);
    expect(localQuotaMode({ ...development, NODE_ENV: "production" })).toBe(false);
    expect(localQuotaMode({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55421" })).toBe(false);
    expect(localQuotaMode({ ...development, NEXT_PUBLIC_SUPABASE_URL: "https://hosted.example" })).toBe(false);
  });
  it.each(["VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_DEPLOYMENT_ID"])("rejects local overrides under hosting marker %s, even unexpected values", marker => {
    for (const value of ["1", "0", "", "production", "unexpected"]) {
      expect(localQuotaMode({ ...development, [marker]: value })).toBe(false);
      expect(localQuotaMode({ ...isolated, [marker]: value })).toBe(false);
    }
  });
  it("requires the full isolated test tuple for the production-build harness", () => {
    expect(localQuotaMode(isolated)).toBe(true);
    for (const field of Object.keys(isolated).filter(key => key !== "NODE_ENV")) expect(localQuotaMode({ ...isolated, [field]: undefined })).toBe(false);
    expect(localQuotaMode({ ...isolated, TEST_DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:55322/postgres" })).toBe(false);
    expect(localQuotaMode({ ...isolated, TEST_SUPABASE_SERVICE_ROLE_KEY: "mismatch" })).toBe(false);
    expect(localQuotaMode({ ...isolated, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" })).toBe(false);
    expect(localQuotaMode({ ...isolated, TEST_DATABASE_URL: isolated.TEST_DATABASE_URL + "?options=unsafe" })).toBe(false);
  });
  it("forged localhost/forwarding headers cannot select elevated quotas on Vercel", async () => {
    vi.stubEnv("IIP_ABUSE_LOCAL_MODE", "development"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", development.NEXT_PUBLIC_SUPABASE_URL);
    const request = new NextRequest("http://localhost/api/test", { headers: { host: "localhost", forwarded: "for=127.0.0.1", "x-forwarded-for": "127.0.0.1", "x-real-ip": "::1", "x-vercel-forwarded-for": "127.0.0.1" } });
    await guardAbuse(request, "signup");
    expect(mocks.rpc.mock.calls.map(call => call[1].max_requests)).toEqual([10, 30]);
  });
  it("ambiguous production with loopback config and forged headers retains normal shared quotas", async () => {
    vi.stubEnv("VERCEL", undefined); vi.stubEnv("VERCEL_ENV", undefined); vi.stubEnv("VERCEL_URL", undefined); vi.stubEnv("VERCEL_DEPLOYMENT_ID", undefined);
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("IIP_ABUSE_LOCAL_MODE", "development");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", development.NEXT_PUBLIC_SUPABASE_URL);
    await guardAbuse(new NextRequest("http://localhost", { headers: { "x-forwarded-for": "127.0.0.1", host: "localhost" } }), "signup");
    expect(mocks.rpc.mock.calls.map(call => call[1].max_requests)).toEqual([10, 30]);
    expect(mocks.rpc.mock.calls[0][1].bucket_key).toBe(bucketHash("signup:ip", "unresolved"));
  });
  it("domain-separates keyed identifiers and never stores raw values", () => {
    expect(bucketHash("signup", "192.0.2.1")).toMatch(/^[a-f0-9]{64}$/);
    expect(bucketHash("signup", "192.0.2.1")).not.toBe(bucketHash("login", "192.0.2.1"));
    vi.stubEnv("ATTEMPT_SIGNING_SECRET", "invalid"); expect(() => bucketHash("x", "y")).toThrow();
  });
  it("keeps the same IP bucket across cookie/session replacement", async () => {
    await guardAbuse(req("iip-session=" + "a".repeat(64)), "signup");
    const bucket = mocks.rpc.mock.calls[0][1].bucket_key;
    mocks.rpc.mockClear(); await guardAbuse(req("iip-session=" + "b".repeat(64)), "signup");
    expect(mocks.rpc.mock.calls[0][1].bucket_key).toBe(bucket);
  });
  it("does not allocate rotated session counters after IP quota denial", async () => {
    mocks.rpc.mockImplementation(() => ({ abortSignal: () => Promise.resolve({ data: [{ allowed: false, retry_after: 30 }] }) }));
    expect((await guardAbuse(req("iip-session=" + "c".repeat(64)), "start"))?.status).toBe(429);
    expect(mocks.rpc).toHaveBeenCalledTimes(abuseLimits.start.length);
  });
  it("uses only dedicated burst windows during sustained administration and enforces both caps", async () => {
    vi.useFakeTimers({ now: 0 });
    const counts = new Map<string, number>();
    mocks.rpc.mockImplementation((_name, { bucket_key, max_requests, seconds }) => ({ abortSignal: async () => {
      const elapsed = Math.floor(Date.now() / 1000), window = Math.floor(elapsed / seconds);
      const key = `${bucket_key}:${seconds}:${window}`;
      const hits = (counts.get(key) ?? 0) + 1;
      counts.set(key, hits);
      return { data: [{ allowed: hits <= max_requests, retry_after: hits <= max_requests ? 0 : seconds - elapsed % seconds }] };
    } }));
    for (let i = 0; i < 720; i++) {
      expect(await guardAbuse(req(), "admin", "trusted-user")).toBeUndefined();
      vi.setSystemTime(Date.now() + 500);
    }
    const limits = [...new Set(mocks.rpc.mock.calls.map(([, args]) => `${args.max_requests}/${args.seconds}`))];
    expect(limits).toEqual(["60/10", "30/10"]);
    for (let i = 0; i < 30; i++) expect(await guardAbuse(req(), "admin", "trusted-user")).toBeUndefined();
    expect((await guardAbuse(req(), "admin", "trusted-user"))?.headers.get("retry-after")).toBe("10");
    for (let i = 0; i < 29; i++) expect(await guardAbuse(req(), "admin", "other-admin")).toBeUndefined();
    mocks.rpc.mockClear();
    expect((await guardAbuse(req(), "admin", "other-admin"))?.status).toBe(429);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 10_000);
    expect(await guardAbuse(req(), "admin", "trusted-user")).toBeUndefined();
  });
  it.each(["signup", "recovery", "login", "erase", "start", "submit"] as const)("keeps %s IP and generic authenticated quotas", async operation => {
    await guardAbuse(req(), operation, "learner");
    expect(mocks.rpc.mock.calls.map(([, args]) => [args.max_requests, args.seconds])).toEqual([...abuseLimits[operation], [60, 60], [300, 3600]]);
  });
  it.each([
    [null, 401], [{ role: "student", approval_status: "approved", email_verified: true }, 403],
    [{ role: "admin", approval_status: "suspended", email_verified: true }, 403],
    [{ role: "admin", approval_status: "approved", email_verified: false }, 403],
    [{ role: "admin", approval_status: "approved", email_verified: true }, 400],
  ] as const)("allocates the administrator quota only for a verified, approved administrator (%j)", async (account, status) => {
    mocks.getUser.mockResolvedValue({ data: { user: account ? { id: "verified-actor", email_confirmed_at: "verified" } : null } });
    mocks.account.mockResolvedValue({ data: account ? [account] : [] });
    const request = new NextRequest("http://localhost/api/admin/import", { method: "POST",
      headers: { origin: "http://localhost", "x-admin-id": "forged" } });
    expect((await adminImport(request)).status).toBe(status);
    expect(mocks.rpc.mock.calls.map(([, args]) => args.bucket_key)).toEqual(status === 400
      ? [bucketHash("admin:ip", "unresolved"), bucketHash("admin:user", "verified-actor")] : []);
  });
  it("returns the longest actual remaining wait and no internal identifiers", async () => {
    mocks.rpc.mockImplementation((_name, args) => ({ abortSignal: () => Promise.resolve({ data: [{ allowed: false, retry_after: args.seconds === 60 ? 9 : 100 }], error: null }) }));
    const result = (await guardAbuse(req(), "signup"))!;
    expect(result.status).toBe(429); expect(result.headers.get("retry-after")).toBe("100");
    expect(await result.text()).not.toMatch(/bucket|192\.0\.2|trusted-user|stack/);
  });
  it.each(["signup", "login", "start", "submit", "admin"] as const)("fails closed on %s storage outages with sanitized diagnostics", async operation => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.rpc.mockImplementation(() => { throw new Error("password=SECRET token=PRIVATE answer=KEY cookie=SESSION"); });
    const response = (await guardAbuse(req(), operation, operation === "admin" ? "verified-actor" : undefined))!;
    expect(response.status).toBe(503); expect(response.headers.get("retry-after")).toBe("5");
    expect(await response.text()).not.toMatch(/SECRET|PRIVATE|KEY|SESSION/);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET|PRIVATE|KEY|SESSION/);
  });
  it("bounds attempt replay independently of changed IP or cookie", async () => {
    await guardAttempt("signed-id"); expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ max_requests: 12, seconds: 600 });
  });
  it("rejects malformed storage responses instead of granting requests", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.rpc.mockImplementation(() => ({ abortSignal: () => Promise.resolve({ data: [{ allowed: false, retry_after: -1 }] }) }));
    expect((await guardAttempt("signed-id"))?.status).toBe(503);
  });
  it.each([undefined, "1", "99999999"])("counts actual streamed bytes despite Content-Length %s", async length => {
    const request = new NextRequest("http://localhost/api/auth/signup", { method: "POST", headers: {
      "content-type": "application/json", ...(length ? { "content-length": length } : {}),
    }, body: JSON.stringify({ data: "x".repeat(16384) }) });
    await expect(readLoginInput(request)).rejects.toMatchObject({ status: 413 });
  });
  it("uses one deadline across multiple body chunks rather than restarting it", async () => {
    vi.useFakeTimers();
    const reader = boundedReader(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1])); } }), 100)!;
    expect((await reader.read()).done).toBe(false);
    await vi.advanceTimersByTimeAsync(60);
    const pending = expect(reader.read()).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(40); await pending; reader.releaseLock();
  });
  it("bounds a never-ending body by the whole-request deadline", async () => {
    vi.useFakeTimers();
    const reader = boundedReader(new ReadableStream({ start() {} }), 100)!;
    const pending = expect(reader.read()).rejects.toBeInstanceOf(RequestInputError);
    await vi.advanceTimersByTimeAsync(100); await pending; reader.releaseLock();
  });
});
