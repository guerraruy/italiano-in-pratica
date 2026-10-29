import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminEditionLifecycle } from "@/components/admin-edition-lifecycle";
const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
const props = { id: "40000000-0000-4000-8000-000000000001", number: 1, visibility: "published" as const, version: "2026-10-29T10:00:00Z", activeRevisionId: "50000000-0000-4000-8000-000000000001" };
beforeEach(() => { push.mockReset(); refresh.mockReset(); });
it("confirms copying, sends only destination metadata and stale tokens, and locks every action during a request", async () => {
  const fetcher = vi.fn().mockReturnValue(new Promise(() => {})); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  const copy = screen.getByRole("button", { name: "Copia in una nuova versione" }); expect(copy).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Confermo la creazione di una versione indipendente" })); await user.dblClick(copy);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ operation: "copy", version: props.version, activeRevisionId: props.activeRevisionId, number: 2, title: "Versione 2" });
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Operazione in corso");
});
it("announces and focuses conflicts, retaining copy fields for review", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ errors: [{ path: "$", message: "Il numero è già utilizzato. Riapri la gestione." }] }) }));
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  await user.clear(screen.getByLabelText("Titolo della nuova versione")); await user.type(screen.getByLabelText("Titolo della nuova versione"), "Ripasso indipendente");
  await user.click(screen.getAllByRole("checkbox")[0]); await user.click(screen.getByRole("button", { name: "Copia in una nuova versione" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus()); expect(screen.getByRole("alert")).toHaveTextContent("Riapri la gestione");
  expect(screen.getByLabelText("Titolo della nuova versione")).toHaveValue("Ripasso indipendente"); expect(push).not.toHaveBeenCalled();
});
it("requires visibility confirmation and returns success to refreshed administration", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, id: props.id }) }); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  expect(screen.getByRole("button", { name: "Archivia versione" })).toBeDisabled();
  await user.click(screen.getAllByRole("checkbox")[1]); await user.click(screen.getByRole("button", { name: "Ritira dalla pubblicazione" }));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ operation: "unpublish", version: props.version, activeRevisionId: props.activeRevisionId });
  await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?gestione=1")); expect(refresh).toHaveBeenCalled();
});
it("keeps archived snapshots copyable while omitting invalid visibility actions; translates network errors", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private internals")));
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} visibility="archived" />);
  expect(screen.queryByRole("button", { name: "Archivia versione" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Controlla le versioni"); expect(screen.getByRole("alert")).not.toHaveTextContent("private internals");
});
