import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminEditionLifecycle } from "@/components/admin-edition-lifecycle";
const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
const props = { id: "40000000-0000-4000-8000-000000000001", number: 1, visibility: "published" as const, version: "2026-10-29T10:00:00Z", activeRevisionId: "50000000-0000-4000-8000-000000000001" };
beforeEach(() => { push.mockReset(); refresh.mockReset(); sessionStorage.clear(); });
it("confirms copying, sends only destination metadata and stale tokens, and locks every action during a request", async () => {
  const fetcher = vi.fn().mockReturnValue(new Promise(() => {})); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  const copy = screen.getByRole("button", { name: "Copia in un nuovo gruppo" }); expect(copy).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Confermo la creazione di un gruppo indipendente" })); await user.dblClick(copy);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ operation: "copy", operationId: expect.stringMatching(/^[a-f0-9-]{36}$/), version: props.version, activeRevisionId: props.activeRevisionId, number: 2, title: "Gruppo 2" });
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Operazione in corso");
});
it("announces and focuses conflicts, retaining copy fields for review", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ errors: [{ path: "$", message: "Il numero è già utilizzato. Riapri la gestione." }] }) }));
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  await user.clear(screen.getByLabelText("Titolo del nuovo gruppo")); await user.type(screen.getByLabelText("Titolo del nuovo gruppo"), "Ripasso indipendente");
  await user.click(screen.getAllByRole("checkbox")[0]); await user.click(screen.getByRole("button", { name: "Copia in un nuovo gruppo" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus()); expect(screen.getByRole("alert")).toHaveTextContent("Riapri la gestione");
  expect(screen.getByLabelText("Titolo del nuovo gruppo")).toHaveValue("Ripasso indipendente"); expect(push).not.toHaveBeenCalled();
});
it("requires visibility confirmation and returns success to refreshed administration", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, id: props.id }) }); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
  expect(screen.getByRole("button", { name: "Archivia gruppo" })).toBeDisabled();
  await user.click(screen.getAllByRole("checkbox")[1]); await user.click(screen.getByRole("button", { name: "Ritira dalla pubblicazione" }));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ operation: "unpublish", version: props.version, activeRevisionId: props.activeRevisionId });
  await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?gestione=1")); expect(refresh).toHaveBeenCalled();
});
it("keeps archived snapshots copyable while omitting invalid visibility actions; translates network errors", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private internals")));
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} visibility="archived" />);
  expect(screen.queryByRole("button", { name: "Archivia gruppo" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button", { name: "Copia in un nuovo gruppo" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Controlla i gruppi"); expect(screen.getByRole("alert")).not.toHaveTextContent("private internals");
});

it("saves the public group name independently of snapshots and reports a specific naming success", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, id: props.id }) }); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} displayName="Identificare il pronome" />);
  expect(screen.getByLabelText("Nome pubblico")).toHaveValue("Identificare il pronome");
  await user.clear(screen.getByLabelText("Nome pubblico")); await user.type(screen.getByLabelText("Nome pubblico"), "Completare la frase");
  await user.click(screen.getByRole("button", { name: "Salva nome" }));
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ operation: "rename", version: props.version, activeRevisionId: props.activeRevisionId, title: "Completare la frase" });
  await waitFor(() => expect(push).toHaveBeenCalledWith("/admin?nome=1")); expect(refresh).toHaveBeenCalled();
});

it("retains one allocation UUID after an uncertain response and starts a new intent for edited fields", async () => {
 const fetcher = vi.fn().mockRejectedValue(new Error("rete")); vi.stubGlobal("fetch", fetcher);
 const user = userEvent.setup(); render(<AdminEditionLifecycle {...props} />);
 await user.click(screen.getByRole("checkbox", {name:"Confermo la creazione di un gruppo indipendente"}));
 const copy = screen.getByRole("button", {name:"Copia in un nuovo gruppo"});
 await user.click(copy); await waitFor(() => expect(copy).toBeEnabled());
 await user.click(copy); await waitFor(() => expect(copy).toBeEnabled());
 const first = JSON.parse(fetcher.mock.calls[0][1].body).operationId;
 expect(JSON.parse(fetcher.mock.calls[1][1].body).operationId).toBe(first);
 expect(sessionStorage.getItem(`iip-group-copy:${props.id}:${props.version}`)).toBe(first);
 await user.clear(screen.getByLabelText("Titolo del nuovo gruppo")); await user.type(screen.getByLabelText("Titolo del nuovo gruppo"), "Nuova copia");
 await user.click(copy); await waitFor(() => expect(copy).toBeEnabled());
 expect(JSON.parse(fetcher.mock.calls[2][1].body).operationId).not.toBe(first);
});
