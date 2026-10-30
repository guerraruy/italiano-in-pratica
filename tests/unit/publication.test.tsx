import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminPublication } from "@/components/admin-publication";
const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
beforeEach(() => { push.mockReset(); refresh.mockReset(); });
const props = { id: "40000000-0000-4000-8000-000000000001", version: "2026-10-29T12:00:00+00:00", activeRevisionId: null };
it("requires explicit confirmation and locks duplicate publication without submitting quiz content", async () => {
  const fetcher = vi.fn().mockReturnValue(new Promise(() => {})); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminPublication {...props} />);
  const button = screen.getByRole("button", { name: "Pubblica questa bozza" }); expect(button).toBeDisabled();
  await user.click(screen.getByRole("checkbox")); await user.dblClick(button);
  expect(fetcher).toHaveBeenCalledTimes(1); expect(screen.getByRole("status")).toHaveTextContent("Pubblicazione in corso");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ version: props.version, activeRevisionId: null });
});
it("announces Italian field errors, focuses feedback even when animation frames are paused, and allows an explicit retry", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 422, json: async () => ({ errors: [{ path: "questions[0].metadata.person", message: "Manca la persona loro." }] }) }));
  const user = userEvent.setup(); render(<AdminPublication {...props} />);
  await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toHaveTextContent("questions[0].metadata.person: Manca la persona loro.");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus()); expect(screen.getByRole("button")).toBeEnabled(); expect(push).not.toHaveBeenCalled();
});
it("returns to the refreshed admin list on success and handles uncertain network results safely", async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error("technical details")).mockResolvedValue({ ok: true, json: async () => ({ success: true }) }); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminPublication {...props} />);
  await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Controlla lo stato del gruppo"); expect(screen.getByRole("alert")).not.toHaveTextContent("technical details");
  await user.click(screen.getByRole("button")); await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?pubblicato=1")); expect(refresh).toHaveBeenCalled();
});
