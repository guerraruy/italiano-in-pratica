import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), signUp: vi.fn(), signOut: vi.fn(), verifyOtp: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: mocks }) }));
import { LearnerSession } from "@/components/learner-session";
import { registrationInput } from "@/lib/auth/learner-validation";
import { POST } from "@/app/api/auth/signup/route";
import { GET, POST as confirm } from "@/app/auth/conferma/route";
import { accountIt } from "@/lib/strings/account-it";
const valid = { email: "synthetic@example.invalid", password: "una-password-lunga", confirmation: "una-password-lunga" };
const request = (body: unknown, origin = "http://localhost") => new NextRequest("http://localhost/api/auth/signup", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const token = "a".repeat(64);
const callback = (body = `token_hash=${token}`, origin = "http://localhost", query = "") =>
  new NextRequest(`http://localhost/auth/conferma${query}`, { method: "POST", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body });
beforeEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });
describe("learner-auth registration and verification boundaries", () => {
  it.each([{ ...valid, email: "bad" }, { ...valid, email: "" }, { ...valid, password: "short" }, { ...valid, confirmation: "other" }, { ...valid, password: "è".repeat(40), confirmation: "è".repeat(40) }, { ...valid, role: "admin" }, { ...valid, approval_status: "approved" }])("rejects invalid fields and privilege inputs", async input => {
    expect(registrationInput.safeParse(input).success).toBe(false);
    expect((await POST(request(input))).status).toBe(400);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("uses credentials only and returns the same response for existing accounts", async () => {
    for (const error of [null, { code: "user_already_exists" }]) {
      mocks.signUp.mockResolvedValue({ data: { session: null }, error });
      const result = await POST(request(valid));
      expect(result.status).toBe(202); expect(await result.json()).toEqual({ ok: true });
      expect(mocks.signUp).toHaveBeenLastCalledWith({ email: valid.email, password: valid.password });
    }
  });
  it("rejects cross-origin requests and hides provider failures", async () => {
    expect((await POST(request(valid, "https://evil.example"))).status).toBe(403);
    mocks.signUp.mockRejectedValue(new Error("SECRET_PROVIDER_DETAIL"));
    const result = await POST(request(valid));
    expect(result.status).toBe(503); expect(await result.text()).not.toContain("SECRET");
  });
  it("clears an unexpected auto-confirmed signup session", async () => {
    mocks.signUp.mockResolvedValue({ data: { session: {} }, error: null });
    expect((await POST(request(valid))).status).toBe(503);
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("serves a no-store callback form without exchanging any GET credential", async () => {
    const page = GET(new NextRequest("http://localhost/auth/conferma"));
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("private, no-store");
    expect(page.headers.get("content-security-policy")).toContain("form-action 'self'");
    expect(await page.text()).toContain('method="post"');
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
  it.each(["?token_hash=bad&type=email", `?token_hash=${token}&type=email`, `?token_hash=${token}&type=recovery`, `?token_hash=${token}&type=email&next=https://evil.example`, `?token_hash=${token}&type=email&type=email`])("rejects legacy query callbacks: %s", async query => {
    const result = await GET(new NextRequest(`http://localhost/auth/conferma${query}`));
    expect(result.headers.get("location")).toBe("/verifica-email?esito=errore");
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
  it("rejects cross-origin, query, duplicate, malformed and oversized POST inputs", async () => {
    for (const invalid of [callback(undefined, "https://evil.example"), callback(undefined, undefined, "?next=/admin"),
      callback(`token_hash=${token}&token_hash=${token}`), callback(`token_hash=${token}&type=recovery`),
      callback("token_hash=bad"), callback(`token_hash=${"a".repeat(1500)}`)]) {
      const result = await confirm(invalid);
      expect(result.headers.get("location")).toBe("/verifica-email?esito=errore");
      expect(await result.text()).toBe("");
    }
    expect(mocks.verifyOtp).not.toHaveBeenCalled();
  });
  it.each(["otp_expired", "invalid_token"])("maps %s without secrets or raw errors", async code => {
    mocks.verifyOtp.mockResolvedValue({ data: {}, error: { code, message: "SECRET_PROVIDER_DETAIL" } });
    const result = await confirm(callback());
    expect(result.headers.get("location")).toBe("/verifica-email?esito=errore");
    expect(result.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await result.text()).toBe("");
  });
  it("exchanges the one-time hash and always uses the fixed account destination", async () => {
    mocks.verifyOtp.mockResolvedValue({ data: { user: { email_confirmed_at: "now" }, session: {} }, error: null });
    const result = await confirm(callback());
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: token, type: "email" });
    expect(result.headers.get("location")).toBe("/account?verifica=ok");
  });
  it("announces Italian field validation without sending invalid credentials", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<LearnerSession register />);
    fireEvent.submit(screen.getByRole("button", { name: "Registrati" }).closest("form")!);
    expect(screen.getByText(accountIt.invalidEmail)).toBeInTheDocument();
    expect(screen.getByLabelText("Indirizzo email")).toHaveAttribute("aria-invalid", "true");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("locks duplicate submissions and navigates without exposing credentials", async () => {
    let finish!: (value: unknown) => void;
    const fetch = vi.fn(() => new Promise(resolve => { finish = resolve; })); vi.stubGlobal("fetch", fetch);
    render(<LearnerSession register />);
    for (const [label, value] of [["Indirizzo email", valid.email], ["Password", valid.password], ["Conferma password", valid.confirmation]]) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
    const form = screen.getByRole("button", { name: "Registrati" }).closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(fetch).toHaveBeenCalledTimes(1); expect(screen.getByRole("button")).toBeDisabled();
    finish({ ok: true });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/verifica-email"));
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
  });
});


describe("verification request log confidentiality", () => {
  it("excludes callback URLs using the installed Next request logger", async () => {
    const { default: config } = await import("@/next.config");
    const { ignoreLoggingIncomingRequests, logRequests } = await import("next/dist/server/dev/log-requests");
    const logging = config.logging;
    if (!logging) throw new Error("Request logging policy required.");
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      for (const url of ["/auth/conferma?token_hash=SYNTHETIC_SECRET&type=email", "/auth/conferma/", "/auth/conferma", "/other?token_hash=SYNTHETIC_SECRET"]) {
        const request = { url } as Parameters<typeof logRequests>[0];
        expect(ignoreLoggingIncomingRequests(request, logging)).toBe(true);
        logRequests(request, { statusCode: 303 } as Parameters<typeof logRequests>[1], logging, BigInt(0), BigInt(1), undefined, undefined, undefined, undefined);
      }
      expect(write).not.toHaveBeenCalled();
      expect(ignoreLoggingIncomingRequests({ url: "/catalogo/categorie/conjugation" } as Parameters<typeof logRequests>[0], logging)).toBe(false);
    } finally { write.mockRestore(); }
  });
});
