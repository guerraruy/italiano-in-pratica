import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AccountPage from "@/app/account/page";
import { accountIt } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";

const { getCurrentAccount, replace, refresh } = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(), replace: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/lib/auth/authorization", () => ({ getCurrentAccount }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
  redirect: (url: string) => { throw new Error(url); },
}));
afterEach(() => vi.unstubAllGlobals());

async function show(role = "student", approval = "approved", verified = true, confirmed = true, email = "utente@example.com") {
  getCurrentAccount.mockResolvedValueOnce({
    status: { role, approval_status: approval, email_verified: verified },
    user: { email, email_confirmed_at: confirmed ? "2026-01-01" : null },
  });
  return render(await AccountPage({ searchParams: Promise.resolve({ verifica: "ok" }) }));
}

const link = (name: string) => screen.queryByRole("link", { name });

it("shows only the masked address and authorized destinations to an administrator", async () => {
  const { container } = await show("admin");
  expect(screen.getByRole("heading", { name: "Amministratore" })).toBeVisible();
  expect(screen.getByText("u••••@example.com")).toBeVisible();
  expect(container.innerHTML).not.toContain("utente@example.com");
  expect(link("Amministrazione")).toHaveAttribute("href", "/admin");
  expect(link("Continua a esercitarti")).toHaveAttribute("href", "/catalogo");
  expect(link("Informativa sulla privacy")).toHaveAttribute("href", "/privacy");
  expect(link("Elimina il mio account")).toBeNull();
  expect(link("Le mie attività")).toBeNull();
  expect(link("I miei progressi")).toBeNull();
});

it("keeps activity, progress and erasure for the approved, verified learner", async () => {
  await show("student", "approved", true, true, "a@example.com");
  expect(screen.getByText("••••@example.com")).toBeVisible();
  expect(screen.getByText(accountIt.verified)).toBeVisible();
  expect(screen.getByText("Account approvato")).toBeVisible();
  expect(link("Le mie attività")).toHaveAttribute("href", "/account/attivita");
  expect(link("I miei progressi")).toHaveAttribute("href", "/account/progressi");
  expect(link("Elimina il mio account")).toHaveAttribute("href", "/account/elimina");
  expect(link("Amministrazione")).toBeNull();
});

it.each([
  ["pending", true, true, accountIt.status.pending],
  ["rejected", true, true, accountIt.status.rejected],
  ["suspended", true, true, accountIt.status.suspended],
  ["approved", false, true, accountIt.unverified],
  ["approved", true, false, accountIt.unverified],
] as const)("keeps public practice for %s with verification %s and confirmation %s", async (status, verified, confirmed, message) => {
  await show("student", status, verified, confirmed);
  expect(screen.getByText(message)).toBeVisible();
  if (!verified || !confirmed) expect(screen.queryByText(accountIt.verified)).toBeNull();
  expect(link("Continua a esercitarti")).toHaveAttribute("href", "/catalogo");
  expect(link("Elimina il mio account")).toHaveAttribute("href", "/account/elimina");
  expect(link("Le mie attività")).toBeNull();
  expect(link("I miei progressi")).toBeNull();
  expect(link("Amministrazione")).toBeNull();
});

it("redirects signed-out visitors and keeps a safe fallback on service failure", async () => {
  getCurrentAccount.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("PRIVATE"));
  const page = () => AccountPage({ searchParams: Promise.resolve({}) });
  await expect(page()).rejects.toThrow("/account/accedi");
  const { container } = render(await page());
  expect(screen.getByRole("alert")).toHaveTextContent(accountIt.unavailable);
  expect(container.innerHTML).not.toContain("PRIVATE");
  expect(screen.getByRole("button", { name: "Esci" })).toBeEnabled();
  expect(link("Continua a esercitarti")).toHaveAttribute("href", "/catalogo");
});

it("retains logout failure recovery, the pending state and the learner login destination", async () => {
  const post = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({ ok: true });
  vi.stubGlobal("fetch", post);
  await show();
  const exit = screen.getByRole("button", { name: "Esci" });
  fireEvent.click(exit);
  expect(exit).toBeDisabled();
  expect(exit.querySelector(".loading-ring")).not.toBeNull();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(adminIt.signOutFailed));
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(exit);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/account/accedi"));
  expect(post).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST" }));
  expect(refresh).toHaveBeenCalledOnce();
});
