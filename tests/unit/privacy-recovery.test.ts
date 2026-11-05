import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { completeErasure } from "@/lib/privacy/erasure";
import type { createGradingClient } from "@/lib/supabase/grading";
const receipt = { userId: "10000000-0000-4000-8000-000000000099", requestId: "10000000-0000-4000-8000-000000000098", expires: 9999999999 };
describe("privacy cross-system recovery", () => {
  it.each(["pending", "verify", "completed"])("verifies %s and avoids repeating completed Auth deletion", async state => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: state }).mockResolvedValueOnce({ data: true });
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    expect(await completeErasure(receipt, (() => ({ rpc, auth: { admin: { deleteUser } } })) as unknown as typeof createGradingClient)).toBe(true);
    expect(deleteUser).toHaveBeenCalledTimes(state === "pending" ? 1 : 0);
    if (state === "pending") expect(deleteUser).toHaveBeenCalledWith(receipt.userId, false);
  });
  it.each(["probe", "auth", "verify"])("does not report success after %s failure", async failure => {
    const rpc = vi.fn().mockResolvedValueOnce(failure === "probe" ? { error: {} } : { data: "pending" }).mockResolvedValueOnce({ data: false });
    const deleteUser = vi.fn().mockResolvedValue(failure === "auth" ? { error: { status: 503 } } : { error: null });
    expect(await completeErasure(receipt, (() => ({ rpc, auth: { admin: { deleteUser } } })) as unknown as typeof createGradingClient)).toBe(false);
    expect(deleteUser).toHaveBeenCalledTimes(failure === "probe" ? 0 : 1);
  });
  it("leaves completion unconfirmed when verification is unavailable after Auth success", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: "pending" }).mockResolvedValueOnce({ error: { code: "provider-unavailable" } });
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    expect(await completeErasure(receipt, (() => ({ rpc, auth: { admin: { deleteUser } } })) as unknown as typeof createGradingClient)).toBe(false);
    expect(deleteUser).toHaveBeenCalledTimes(1);
  });
  it("propagates a lost Auth acknowledgment for safe route failure and later reconciliation", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "pending" });
    const deleteUser = vi.fn().mockRejectedValue(new Error("synthetic transport interruption"));
    await expect(completeErasure(receipt, (() => ({ rpc, auth: { admin: { deleteUser } } })) as unknown as typeof createGradingClient)).rejects.toThrow("synthetic transport interruption");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
