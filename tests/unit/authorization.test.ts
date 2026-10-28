import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { getUser, rpc } = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, rpc }) }));
import { getCurrentUser, getCurrentAccount, requireAdmin, requireApprovedLearner } from "@/lib/auth/authorization";

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "trusted-id", email_confirmed_at: "2026-10-28" } }, error: null });
  rpc.mockResolvedValue({ data: [{ role: "student", approval_status: "approved", email_verified: true }], error: null });
});
describe("server authorization", () => {
  it("validates identity and fetches only the current status without a caller ID", async () => {
    expect(await getCurrentUser()).toMatchObject({ id: "trusted-id" });
    expect(await requireApprovedLearner()).toMatchObject({ user: { id: "trusted-id" } });
    expect(rpc).toHaveBeenCalledWith("get_my_account_status");
  });
  it("permits provisioned administrators", async () => {
    rpc.mockResolvedValue({ data: [{ role: "admin", approval_status: "approved", email_verified: true }], error: null });
    expect(await requireAdmin()).toMatchObject({ status: { role: "admin" } });
    await expect(requireApprovedLearner()).rejects.toMatchObject({ status: 403 });
  });
  it("handles missing sessions consistently", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    expect(await getCurrentAccount()).toBeNull();
    await expect(requireAdmin()).rejects.toMatchObject({ status: 401, message: "Accedi per continuare." });
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["pending", "rejected", "suspended"])("exposes %s status but refuses protected access", async (state) => {
    rpc.mockResolvedValue({ data: [{ role: "student", approval_status: state, email_verified: true }], error: null });
    expect(await getCurrentAccount()).toMatchObject({ status: { approval_status: state } });
    await expect(requireApprovedLearner()).rejects.toMatchObject({ status: 403 });
  });
  it("ignores forged user metadata", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "trusted-id", email_confirmed_at: "now", user_metadata: { role: "admin", approval_status: "approved" } } }, error: null });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });
  it.each([false, true])("requires verified email from Auth and the database (%s)", async (databaseVerified) => {
    getUser.mockResolvedValue({ data: { user: { id: "trusted-id", email_confirmed_at: null } }, error: null });
    rpc.mockResolvedValue({ data: [{ role: "student", approval_status: "approved", email_verified: databaseVerified }], error: null });
    await expect(requireApprovedLearner()).rejects.toMatchObject({ status: 403 });
  });
  it("rejects stale verification even if the validated Auth user is confirmed", async () => {
    rpc.mockResolvedValue({ data: [{ role: "student", approval_status: "approved", email_verified: false }], error: null });
    await expect(requireApprovedLearner()).rejects.toMatchObject({ status: 403 });
  });
  it.each([[], [{ role: "owner" }], null])("fails closed for missing/malformed status %j", async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    await expect(requireAdmin()).rejects.toHaveProperty("status");
  });
  it("translates provider and transport errors without exposing details", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "private provider detail" } });
    await expect(requireAdmin()).rejects.toMatchObject({ status: 503, message: "Impossibile verificare i permessi. Riprova più tardi." });
    getUser.mockRejectedValue(new Error("private transport detail"));
    await expect(getCurrentUser()).rejects.toMatchObject({ status: 503 });
  });
});
