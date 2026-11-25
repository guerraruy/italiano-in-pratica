import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminImport } from "@/components/admin-import";
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => { push.mockReset(); });
it("submits the unmodified JSON and explicit action and redirects only on confirmed save", async () => {
  const fetcher = vi.fn().mockResolvedValue({ status: 201, json: async () => ({ id: "40000000-0000-4000-8000-000000000001" }) });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'testo');
  await user.click(screen.getByRole("button", { name: "Valida e salva bozza" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/bozze/40000000-0000-4000-8000-000000000001"));
  expect(fetcher.mock.calls[0][1]).toMatchObject({ body: "testo", headers: { "X-Import-Action": "new-edition", "X-Import-Source": "paste" } });
});
it("retains input and announces path-based Italian errors with inert text", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 422, json: async () => ({ errors: [{ path: "questions[0].prompt", message: "<script>Errore</script>" }] }) }));
  const user = userEvent.setup(); const { container } = render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "draft-revision");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'contenuto');
  await user.click(screen.getByRole("button", { name: "Valida e salva bozza" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("questions[0].prompt: <script>Errore</script>");
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getByLabelText("Contenuto JSON")).toHaveValue("contenuto"); expect(push).not.toHaveBeenCalled();
});
it("translates unknown network failures without technical detail", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("PRIVATE_FAILURE")));
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'contenuto');
  await user.click(screen.getByRole("button", { name: "Valida e salva bozza" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile confermare il salvataggio.");
  expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE_FAILURE");
});

it("shows required file feedback in Italian and preserves the selected filename on cancel", async () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.selectOptions(screen.getByLabelText("Origine del JSON"), "file");
  await user.click(screen.getByRole("button", { name: "Valida e salva bozza" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Seleziona un file JSON.");
  expect(fetcher).not.toHaveBeenCalled();
  const input = screen.getByLabelText<HTMLInputElement>("File JSON");
  const file = new File(['{"schemaVersion":1}'], "bozza.json", { type: "application/json" });
  await user.upload(input, file);
  expect(screen.getByText("bozza.json")).toBeVisible(); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent(input, new Event("cancel", { bubbles: true }));
  expect(input.files?.[0]).toBe(file); expect(screen.getByText("bozza.json")).toBeVisible();
});
