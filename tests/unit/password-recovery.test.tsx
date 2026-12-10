import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), getUser: vi.fn(), getSession: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(), guard: vi.fn(), consume: vi.fn(), replace: vi.fn(), refresh: vi.fn(), cookies: new Map<string, string>() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (key: string) => mocks.cookies.has(key) ? { value: mocks.cookies.get(key) } : undefined, set: (key: string, value: string) => mocks.cookies.set(key, value) }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: mocks }) }));
vi.mock("@/lib/abuse/limits", () => ({ guardAbuse: mocks.guard, consumeLimit: mocks.consume }));
import { POST as requestReset } from "@/app/api/auth/recovery/route";
import { POST as reset } from "@/app/api/auth/password-reset/route";
import { GET as recoveryPage, POST as callback } from "@/app/auth/recupera/route";
import { createRecoveryProof, readRecoveryProof, RECOVERY_COOKIE, recoveryCookieOptions, sessionId } from "@/lib/auth/recovery-proof";
import { PasswordRecovery } from "@/components/password-recovery";
import { recoveryIt as t } from "@/lib/strings/recovery-it";
const sid = "11111111-1111-4111-8111-111111111111", uid = "22222222-2222-4222-8222-222222222222";
const access = "e30." + Buffer.from(JSON.stringify({ session_id: sid })).toString("base64url") + ".test";
const req = (body: unknown, origin = "http://localhost") => new NextRequest("http://localhost/api/auth/recovery", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const callbackPost = (origin = "http://localhost") => new NextRequest("http://localhost/auth/recupera", {
  method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: `token_hash=${"a".repeat(64)}`,
});
const password = { password: "Nuova-password-123!", confirmation: "Nuova-password-123!" };
beforeEach(() => { vi.stubEnv("ATTEMPT_SIGNING_SECRET", "a".repeat(64)); mocks.cookies.clear(); vi.clearAllMocks(); mocks.guard.mockResolvedValue(undefined); mocks.consume.mockResolvedValue(0); mocks.getUser.mockResolvedValue({ data: { user: { id: uid, email_confirmed_at: "verified" } }, error: null }); mocks.getSession.mockResolvedValue({ data: { session: { access_token: access } } }); mocks.updateUser.mockResolvedValue({ error: null }); mocks.signOut.mockResolvedValue({ error: null }); });
describe("recovery proof and strict callback", () => {
  it("allows the cross-site mail redirect without exposing or extending the proof cookie", () => {
    expect(recoveryCookieOptions.sameSite).toBe("lax");
    expect(recoveryCookieOptions.httpOnly).toBe(true);
    expect(recoveryCookieOptions.secure).toBe(process.env.NODE_ENV === "production");
    expect(recoveryCookieOptions.path).toBe("/");
    expect(recoveryCookieOptions.maxAge).toBe(900);
  });
  it("rejects tampering, expiry, bad tokens and missing signing configuration", () => {
    const p = createRecoveryProof(uid, sid, 1000);
    expect(!!readRecoveryProof(p, 1000)).toBe(true);
    expect(readRecoveryProof(p + "x", 1000)).toBeNull(); expect(readRecoveryProof(p, 901001)).toBeNull();
    expect(sessionId("invalid")).toBeNull();
    vi.stubEnv("ATTEMPT_SIGNING_SECRET", ""); expect(() => createRecoveryProof(uid, sid)).toThrow();
  });
  it.each(["type=email", "type=recovery&type=email", "type=recovery&next=https://evil.invalid", "type=recovery&token_hash=extra"])("refuses callback parameter manipulation: %s", async suffix => {
    const response = await recoveryPage(new NextRequest("http://localhost/auth/recupera?token_hash=" + "a".repeat(64) + "&" + suffix));
    expect(response.headers.get("location")).toBe("/password-dimenticata?esito=errore"); expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
  it("rejects cross-origin exchanges without disturbing an active recovery proof", async () => {
    const proof = createRecoveryProof(uid, sid);
    mocks.cookies.set(RECOVERY_COOKIE, proof);
    expect((await callback(callbackPost("https://evil.invalid"))).headers.get("location")).toBe("/password-dimenticata?esito=errore");
    expect(mocks.cookies.get(RECOVERY_COOKIE)).toBe(proof);
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
  it("handles expired OTP without a session, token echo or reset proof", async () => {
    mocks.verifyOtp.mockResolvedValue({ error: { code: "otp_expired" }, data: { user: null, session: null } });
    const response = await callback(callbackPost());
    expect(response.headers.get("location")).toBe("/password-dimenticata?esito=errore");
    expect(mocks.cookies.get(RECOVERY_COOKIE)).toBe(""); expect(await response.text()).toBe("");
  });
  it("exchanges recovery OTP, binds HttpOnly proof and redirects without the token", async () => {
    mocks.verifyOtp.mockResolvedValue({ error: null, data: { user: { id: uid, email_confirmed_at: "verified" }, session: { access_token: access } } });
    const response = await callback(callbackPost());
    expect(response.headers.get("location")).toBe("/nuova-password"); expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(!!readRecoveryProof(mocks.cookies.get(RECOVERY_COOKIE))).toBe(true);
    expect(await response.text()).toBe("");
  });
});
describe("request neutrality and reset authorization", () => {
  it("rejects a cross-site reset POST even with a valid recovery proof", async () => {
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, sid));
    expect((await reset(req(password, "https://mail.example.invalid"))).status).toBe(403);
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.consume).not.toHaveBeenCalled();
  });
  it("returns identical result for existing/unknown/provider-throttled addresses", async () => {
    for (const error of [null, { code: "user_not_found" }, { status: 429 }]) {
      mocks.resetPasswordForEmail.mockResolvedValue({ error }); const r = await requestReset(req({ email: "test@example.invalid" }));
      expect(r.status).toBe(202); expect(await r.json()).toEqual({ ok: true });
    }
  });
  it("rejects origin, malformed input and oversized bodies before email sending", async () => {
    expect((await requestReset(req({ email: "test@example.invalid" }, "https://evil.invalid"))).status).toBe(403);
    expect((await requestReset(req({ email: "bad" }))).status).toBe(400);
    expect((await requestReset(req({ email: "a".repeat(17000) }))).status).toBe(413);
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });
  it("requires recovery proof even for a signed-in administrator", async () => {
    expect((await reset(req(password))).status).toBe(401); expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("rejects swapped session, expired proof and duplicate use", async () => {
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, "33333333-3333-4333-8333-333333333333"));
    expect((await reset(req(password))).status).toBe(401);
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, sid, Date.now() - 900001));
    expect((await reset(req(password))).status).toBe(401);
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, sid)); mocks.consume.mockResolvedValue(900);
    expect((await reset(req(password))).status).toBe(401); expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("validates password confirmation/UTF8 limits before consuming proof", async () => {
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, sid));
    for (const p of [{ ...password, confirmation: "different" }, { password: "à".repeat(40), confirmation: "à".repeat(40) }]) expect((await reset(req(p))).status).toBe(400);
    expect(mocks.consume).not.toHaveBeenCalled();
  });
  it("updates only password once, clears proof and signs out globally", async () => {
    mocks.cookies.set(RECOVERY_COOKIE, createRecoveryProof(uid, sid));
    expect((await reset(req(password))).status).toBe(200);
    expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith({ password: password.password });
    expect(mocks.cookies.get(RECOVERY_COOKIE)).toBe(""); expect(mocks.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect((await reset(req(password))).status).toBe(401);
  });
});
describe("Italian recovery interface", () => {
  it("locks duplicate sends, clears email and announces neutral feedback", async () => {
    let done!: (v: unknown) => void; const fetch = vi.fn(() => new Promise(r => { done = r; })); vi.stubGlobal("fetch", fetch);
    render(<PasswordRecovery />); fireEvent.change(screen.getByLabelText("Indirizzo email"), { target: { value: "test@example.invalid" } });
    const form = screen.getByRole("button", { name: t.send }).closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form); expect(fetch).toHaveBeenCalledTimes(1); done({ ok: true });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(t.sent)); expect(screen.getByLabelText("Indirizzo email")).toHaveValue("");
  });
  it("rejects password mismatch without a network call", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); render(<PasswordRecovery reset />);
    fireEvent.submit(screen.getByRole("button", { name: t.save }).closest("form")!);
    expect(fetch).not.toHaveBeenCalled(); expect(screen.getByRole("status").textContent).toContain("password");
  });
});

describe("recovery URL confidentiality", () => {
  it("suppresses recovery callback URLs in the installed Next request logger", async () => {
    const { default: config } = await import("@/next.config");
    const { ignoreLoggingIncomingRequests } = await import("next/dist/server/dev/log-requests");
    if (!config.logging) throw Error("Callback logging suppression required");
    for (const url of ["/auth/recupera", "/auth/recupera?token_hash=synthetic&type=recovery"]) {
      expect(ignoreLoggingIncomingRequests({ url } as Parameters<typeof ignoreLoggingIncomingRequests>[0], config.logging)).toBe(true);
    }
  });
});
