// @vitest-environment node
import { createServer } from "node:http";
import { expect, it, vi } from "vitest";
import { z } from "zod";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: async () => ({ user: { id: "10000000-0000-4000-8000-000000000001" } }) }));
import { nativeAdminRpc } from "@/lib/admin/scalable-transport";

it.each(["headers", "body", "success"])("bounds %s delivery with real HTTP/SDK and no mutation retry", async mode => {
  let requests = 0;
  let arrived!: () => void;
  const received = new Promise<void>(resolve => { arrived = resolve; });
  // Real loopback HTTP and real SDK, no database or real credentials. The peer
  // accepts the request but loses response delivery after the SQL service boundary.
  const server = createServer((request, response) => {
    requests++; request.resume(); arrived();
    if (mode === "body") { response.writeHead(200, { "Content-Type": "application/json" }); response.write('{"enabled":'); }
    if (mode === "success") { response.writeHead(200, { "Content-Type": "application/json" }); response.end('{"enabled":true}'); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Loopback listener required");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `http://127.0.0.1:${address.port}`);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-deadline-key");
  vi.stubEnv("SCALABLE_ADMIN_TRANSPORT_ENABLED", "1");
  // Shorten only the test timer. The caller must request the fixed production
  // duration; real sockets, fetch, response parsing and abort remain unmocked.
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
    expect(ms).toBe(80_000);
    return realTimeout(100);
  });
  const started = performance.now();
  const pending = nativeAdminRpc("capability", {}, z.strictObject({ enabled: z.literal(true) })).then(
    value => value, error => error);
  try {
    await received;
    const result = await pending;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(timeout).toHaveBeenCalledOnce();
    if (mode === "success") expect(result).toEqual({ enabled: true });
    else expect(result).toMatchObject({ status: 503 });
    expect(requests).toBe(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await pending;
    timeout.mockRestore();
    vi.unstubAllEnvs();
  }
});
