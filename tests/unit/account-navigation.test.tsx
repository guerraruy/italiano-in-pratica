import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/account" }));
const { getCurrentAccount } = vi.hoisted(() => ({ getCurrentAccount: vi.fn() }));
vi.mock("@/lib/auth/authorization", () => ({ getCurrentAccount }));
import { AccountNavigation } from "@/components/account-navigation";
describe("trusted account navigation", () => {
  it("offers registration and login to guests and preserves administrator entry", async () => {
    getCurrentAccount.mockResolvedValue(null);
    render(await AccountNavigation());
    expect(screen.getByRole("link", { name: "Accedi" })).toHaveAttribute("href", "/account/accedi");
    expect(screen.getByRole("link", { name: "Registrati" })).toHaveAttribute("href", "/registrati");
    expect(screen.getByRole("link", { name: "Amministrazione" })).toHaveAttribute("href", "/admin");
  });
  it.each(["student", "admin"])("shows minimal account navigation for a stored %s role", async role => {
    getCurrentAccount.mockResolvedValue({ status: { role }, user: { email: "PRIVATE_EMAIL", access_token: "PRIVATE_TOKEN" } });
    const { container } = render(await AccountNavigation());
    expect(screen.getByRole("link", { name: "Il mio account" })).toHaveAttribute("href", "/account");
    expect(screen.queryByRole("link", { name: "Registrati" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Amministrazione" }) !== null).toBe(role === "admin");
    expect(container.innerHTML).not.toContain("PRIVATE_");
  });
  it("keeps public navigation available when Auth is unavailable", async () => {
    getCurrentAccount.mockRejectedValue(new Error("PRIVATE_PROVIDER_DETAIL"));
    const { container } = render(await AccountNavigation());
    expect(screen.getByRole("link", { name: "Accedi" })).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("PRIVATE_PROVIDER_DETAIL");
  });
});
