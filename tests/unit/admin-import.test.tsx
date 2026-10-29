import { render, screen, waitFor } from "@testing-library/react";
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
