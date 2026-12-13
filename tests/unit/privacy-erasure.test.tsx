import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), getCurrentAccount: vi.fn(), verifyErasurePassword: vi.fn(), beginErasure: vi.fn(), completeErasure: vi.fn(), signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks }));
vi.mock("@/lib/auth/authorization", async original => ({ ...await original<typeof import("@/lib/auth/authorization")>(), getCurrentAccount: mocks.getCurrentAccount }));
vi.mock("@/lib/privacy/erasure", () => mocks);
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { signOut: mocks.signOut } }) }));
import { AccountErasure } from "@/components/account-erasure";
import PrivacyPage from "@/app/privacy/page";
import { POST } from "@/app/api/account/erase/route";
import { ERASURE_COOKIE, issueReceipt, readReceipt } from "@/lib/privacy/receipt";
import { privacyIt as t } from "@/lib/strings/privacy-it";
const userId = "10000000-0000-4000-8000-000000000099", requestId = "10000000-0000-4000-8000-000000000098";
const prepare = { action: "prepare", password: "synthetic-password", confirmation: "ELIMINA" };
function request(body: unknown, origin: string | null = "http://localhost", receipt?: string) {
  return new NextRequest("http://localhost/api/account/erase", { method: "POST", headers: { ...(origin ? { origin } : {}), "content-type": "application/json", ...(receipt ? { cookie: `${ERASURE_COOKIE}=${receipt}` } : {}) }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.stubEnv("ATTEMPT_SIGNING_SECRET", "ab".repeat(32));
  mocks.getCurrentAccount.mockResolvedValue({ user: { id: userId, email: "fixture@example.invalid" }, status: { role: "student", approval_status: "pending" } });
  mocks.verifyErasurePassword.mockResolvedValue({ verified: true });
  mocks.beginErasure.mockResolvedValue(requestId); mocks.completeErasure.mockResolvedValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("privacy erasure boundaries", () => {
  it("publishes the approved contact, processing grounds and retention terms in the relevant sections", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(t.title);
    expect(screen.getByRole("link", { name: t.email })).toHaveAttribute("href", `mailto:${t.email}`);
    expect(screen.getAllByText(/Ruy Guerra/).length).toBeGreaterThan(0);
    const section = (name: RegExp) => within(screen.getByRole("region", { name }));
    const grounds = section(/Finalità e basi giuridiche/);
    expect(grounds.getByText(/articolo 6, paragrafo 1, lettera b\), del GDPR/)).toBeVisible();
    expect(grounds.getByText(/lettera f\), sulla base del legittimo interesse/)).toBeVisible();

    const retention = section(/Conservazione/);
    expect(retention.getByText(/verifica manualmente le registrazioni non confermate dopo 30 giorni dalla registrazione/)).toBeVisible();
    expect(retention.getByText(/confermate ma in attesa dopo 90 giorni dalla verifica/)).toBeVisible();
    expect(retention.getByText(/rifiutate dopo 90 giorni dal rifiuto/)).toBeVisible();
    expect(retention.getByText(/revisione entro 12 mesi dalla sospensione/)).toBeVisible();
    expect(retention.getByText(/non esegue cancellazioni periodiche automatiche/)).toBeVisible();

    const providers = section(/Fornitori e trasferimenti/);
    expect(providers.getByText(/contenuto delle email e i relativi registri per 30 giorni/)).toBeVisible();
    const backups = section(/Copie di sicurezza/);
    expect(backups.getByText(/fino a sette giorni per le copie ordinarie/)).toBeVisible();
    expect(backups.getByText(/fino a 30 giorni dall’apertura al pubblico per la copia precedente al lancio/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/GDPR.certificat|Partita IVA|DPO|sede legale/);
  });
  it("binds receipts to exact request/identity, rejects tampering and expiration", () => {
    const token = issueReceipt(userId, requestId, 1000);
    expect(readReceipt(token, 1000)).toEqual({ userId, requestId, expires: 1900 });
    expect(readReceipt(token, 1900)).toBeNull(); expect(readReceipt(token, 999)).toBeNull();
    expect(readReceipt(token + "a", 1000)).toBeNull(); expect(readReceipt(token.replace(/^./, "X"), 1000)).toBeNull();
    expect(readReceipt(undefined)).toBeNull();
  });
  it.each([null, "https://evil.example"])("rejects missing/cross origin %s before mutation", async origin => {
    expect((await POST(request(prepare, origin))).status).toBe(403); expect(mocks.beginErasure).not.toHaveBeenCalled();
  });
  it.each([{ ...prepare, target: userId }, { ...prepare, actor: userId }, { ...prepare, role: "admin" }, { ...prepare, approval_status: "approved" }, { ...prepare, confirmation: "elimina" }, { action: "prepare", confirmation: "ELIMINA" }])("rejects forged/bypassed inputs", async body => {
    expect((await POST(request(body))).status).toBe(400); expect(mocks.beginErasure).not.toHaveBeenCalled();
  });
  it("denies anonymous and administrator preparation", async () => {
    mocks.getCurrentAccount.mockResolvedValueOnce(null);
    expect((await POST(request(prepare))).status).toBe(401);
    mocks.getCurrentAccount.mockResolvedValueOnce({ user: { id: userId }, status: { role: "admin" } });
    expect((await POST(request(prepare))).status).toBe(403); expect(mocks.beginErasure).not.toHaveBeenCalled();
  });
  it("requires an actual password challenge and never begins on its failure", async () => {
    mocks.verifyErasurePassword.mockResolvedValue({ verified: false });
    expect((await POST(request(prepare))).status).toBe(401); expect(mocks.beginErasure).not.toHaveBeenCalled();
  });
  it("returns only preparation, stores a protected receipt and never deletes in phase one", async () => {
    const result = await POST(request(prepare));
    expect(await result.json()).toEqual({ prepared: true });
    expect(mocks.verifyErasurePassword).toHaveBeenCalledWith(userId, "fixture@example.invalid", prepare.password);
    expect(mocks.beginErasure).toHaveBeenCalledWith(userId); expect(mocks.completeErasure).not.toHaveBeenCalled();
    const cookie = result.cookies.get(ERASURE_COOKIE)!;
    expect(readReceipt(cookie.value)).toMatchObject({ userId, requestId });
    expect(result.headers.get("set-cookie")).toMatch(/HttpOnly/); expect(result.headers.get("set-cookie")).toMatch(/SameSite=strict/);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
  });
  it("rejects expired/missing receipts and switching to another user or admin", async () => {
    expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }))).status).toBe(401);
    for (const account of [{ user: { id: requestId }, status: { role: "student" } }, { user: { id: userId }, status: { role: "admin" } }]) {
      mocks.getCurrentAccount.mockResolvedValueOnce(account);
      expect((await POST(request({ action: "complete", confirmation: "ELIMINA" }, "http://localhost", issueReceipt(userId, requestId)))).status).toBe(403);
    }
    expect(mocks.completeErasure).not.toHaveBeenCalled();
  });
  it("returns no success before verification and redacts unexpected errors", async () => {
    for (const value of [false, new Error("PRIVATE_PROVIDER_SQL")]) {
      if (value instanceof Error) mocks.completeErasure.mockRejectedValueOnce(value); else mocks.completeErasure.mockResolvedValueOnce(value);
      const response = await POST(request({ action: "complete", confirmation: "ELIMINA" }, "http://localhost", issueReceipt(userId, requestId)));
      expect(response.status).toBe(503); expect(await response.text()).not.toContain("PRIVATE_");
    }
  });
  it("announces confirmation errors and does not send a request", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); render(<AccountErasure />);
    expect(screen.getByLabelText(t.confirmation)).toHaveAttribute("maxlength", "7");
    fireEvent.submit(screen.getByRole("button").closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(t.invalid); expect(screen.getByRole("alert")).toHaveFocus(); expect(fetch).not.toHaveBeenCalled();
  });
  it("locks duplicates, prepares before deletion and navigates only on verified success", async () => {
    let finish!: (value: unknown) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetch); render(<AccountErasure />);
    fireEvent.change(screen.getByLabelText(t.password), { target: { value: prepare.password } }); fireEvent.change(screen.getByLabelText(t.confirmation), { target: { value: "ELIMINA" } });
    const form = screen.getByRole("button").closest("form")!; fireEvent.submit(form); fireEvent.submit(form);
    expect(fetch).toHaveBeenCalledTimes(1); expect(screen.getByRole("button")).toBeDisabled();
    finish({ ok: true, json: async () => ({ prepared: true }) });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/account/eliminato"));
    expect(fetch).toHaveBeenCalledTimes(2); expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ action: "complete", confirmation: "ELIMINA" });
  });
  it("restores the fresh-password form and announces a missing or expired receipt", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    render(<AccountErasure resume />);
    fireEvent.change(screen.getByLabelText(t.confirmation), { target: { value: "ELIMINA" } });
    fireEvent.submit(screen.getByRole("button").closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(t.expired));
    expect(screen.getByLabelText(t.password)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveFocus();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
