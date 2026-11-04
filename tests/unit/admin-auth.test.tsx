import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const { replace, refresh, signInWithPassword, signOut, getUser, rpc } = vi.hoisted(() => ({
  replace: vi.fn(), refresh: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn(), getUser: vi.fn(), rpc: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signInWithPassword, signOut, getUser }, rpc }) }));
import { AdminSession } from "@/components/admin-session";
import { POST } from "@/app/api/auth/login/route";
import { GET } from "@/app/api/admin/quizzes/route";
import { adminIt } from "@/lib/strings/admin-it";

const request = (body: string, origin = "http://localhost") => new NextRequest("http://localhost/api/auth/login", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body,
});
beforeEach(() => { vi.resetAllMocks(); });

describe("admin auth safe failures", () => {
  it("does not send malformed, excessive or cross-origin credentials to Auth", async () => {
    for (const body of ["{", JSON.stringify({ email: "invalid", password: "p" })]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect((await POST(request("x".repeat(17000)))).status).toBe(413);
    expect((await POST(request("{}", "https://evil.example"))).status).toBe(403);
    expect(signInWithPassword).not.toHaveBeenCalled();
  });
  it("preserves provider throttling as 429 rather than a credential failure", async () => {
    signInWithPassword.mockResolvedValue({ error: { status: 429, message: "PRIVATE_PROVIDER_DETAIL" } });
    const response = await POST(request(JSON.stringify({ email: "admin@example.invalid", password: "test-password" })));
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Hai effettuato troppe richieste. Riprova tra poco." });
  });
  it("maps provider exceptions into Italian without leaking raw details", async () => {
    signInWithPassword.mockRejectedValue(new Error("PRIVATE_PROVIDER_DETAIL"));
    const response = await POST(request(JSON.stringify({ email: "admin@example.invalid", password: "test" })));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: adminIt.unavailable });
  });
  it("fails closed on status outages before reading any administrative data", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "test", email_confirmed_at: "now" } }, error: null });
    rpc.mockRejectedValue(new Error("PRIVATE_PROVIDER_DETAIL"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: adminIt.unavailable });
  });
  it("renders labeled controls and safely announces untrusted network errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: "PRIVATE_PROVIDER_DETAIL" }) }));
    render(<AdminSession />);
    fireEvent.change(screen.getByLabelText(adminIt.email), { target: { value: "admin@example.invalid" } });
    fireEvent.change(screen.getByLabelText(adminIt.password), { target: { value: "test-password" } });
    fireEvent.submit(screen.getByRole("button", { name: adminIt.signIn }).closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(adminIt.unavailable));
    expect(screen.queryByText("PRIVATE_PROVIDER_DETAIL")).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
