import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { basicQuiz } from "../fixtures/import-schema";
import { AdminAdvancedImport as AdminImport } from "@/components/admin-advanced-import";
const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => { push.mockReset(); });
it("submits the unmodified JSON and explicit action and redirects only on confirmed save", async () => {
  const data = basicQuiz();
  const fetcher = vi.fn().mockResolvedValueOnce({ status: 200, json: async () => ({ preview: true, data,
    report: { category: "Articoli", group: "Gruppo 1", total: 2, subtopicCount: 0, subtopics: [] }, token: "preview-proof" }) })
    .mockResolvedValueOnce({ status: 201, json: async () => ({ id: "40000000-0000-4000-8000-000000000001" }) });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'testo');
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(await screen.findByRole("heading", { name: "Controlla l’importazione" })).toBeVisible();
  expect(push).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Valida e salva bozza" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/bozze/40000000-0000-4000-8000-000000000001"));
  expect(fetcher.mock.calls[1][1]).toMatchObject({ body: "testo", headers: { "X-Import-Action": "new-edition", "X-Import-Source": "paste" } });
});
it("retains input and announces path-based Italian errors with inert text", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 422, json: async () => ({ errors: [{ path: "questions[0].prompt", message: "<script>Errore</script>" }] }) }));
  const user = userEvent.setup(); const { container } = render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "draft-revision");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'contenuto');
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("questions[0].prompt: <script>Errore</script>");
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getByLabelText("Contenuto JSON")).toHaveValue("contenuto"); expect(push).not.toHaveBeenCalled();
});
it("translates unknown network failures without technical detail", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("PRIVATE_FAILURE")));
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.type(screen.getByLabelText("Contenuto JSON"), 'contenuto');
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile confermare il salvataggio.");
  expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE_FAILURE");
});

it("shows required file feedback in Italian and preserves the selected filename on cancel", async () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup(); render(<AdminImport />);
  await user.selectOptions(screen.getByLabelText("Operazione"), "new-edition");
  await user.selectOptions(screen.getByLabelText("Origine del JSON"), "file");
  await user.click(screen.getByRole("button", { name: "Anteprima dell’importazione" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Seleziona un file JSON.");
  expect(fetcher).not.toHaveBeenCalled();
  const input = screen.getByLabelText<HTMLInputElement>("File JSON");
  const file = new File(['{"schemaVersion":1}'], "bozza.json", { type: "application/json" });
  await user.upload(input, file);
  expect(screen.getByText("bozza.json")).toBeVisible(); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent(input, new Event("cancel", { bubbles: true }));
  expect(input.files?.[0]).toBe(file); expect(screen.getByText("bozza.json")).toBeVisible();
});

it("runs one automatic import when the file change is delivered twice", async () => {
  const { AdminImport: FileImport } = await import("@/components/admin-import");
  const raw = JSON.stringify(basicQuiz());
  const groupId = "30000000-0000-4000-8000-000000000001", revisionId = "40000000-0000-4000-8000-000000000001";
  const calls: string[] = [];
  const response = (value: object) => new Response(JSON.stringify(value), { status: 200 });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (headers.get("x-import-preview")) { calls.push("proof"); return response({ token: "token", incoming: 2, warnings: [] }); }
    if (headers.has("x-import-action")) { calls.push("save"); return response({ id: revisionId }); }
    if (headers.get("x-admin-operation") === "import-group") return response({ groupId });
    return response({ id: groupId, name: "Gruppo di prova", category: "grammar:articoli", number: 1,
      active: null, draft: { id: revisionId, number: 1, count: 2, lastBatch: null }, native: null });
  }));
  render(<FileImport groups={[]} />);
  expect(screen.queryByLabelText("Origine del JSON")).not.toBeInTheDocument();
  const input = screen.getByLabelText<HTMLInputElement>("File JSON");
  const file = new File([raw], "lotto.json", { type: "application/json" });
  const read = vi.fn(async () => new TextEncoder().encode(raw).buffer);
  Object.defineProperty(file, "arrayBuffer", { value: read });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.change(input, { target: { files: [file] } });
  expect(await screen.findByText("Importazione completata: 2 domande aggiunte. Totale nella bozza: 2.")).toBeVisible();
  expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(groupId);
  expect(screen.getByRole("button", { name: "Scegli file JSON" })).toBeEnabled();
  expect(read).toHaveBeenCalledTimes(1);
  expect(calls).toEqual(["proof", "save"]);
  expect(push).not.toHaveBeenCalled();
  window.history.replaceState(null, "", "/");
});

it("updates the destination on client route changes and defers them while a file is protected", async () => {
  const { AdminImport: FileImport } = await import("@/components/admin-import");
  const first = "30000000-0000-4000-8000-000000000001", second = "30000000-0000-4000-8000-000000000002";
  const groups = [{ id: first, label: "Articoli" }, { id: second, label: "Coniugazioni" }];
  const destination = (id: string, name: string) => ({ id, name, category: "grammar:articoli", number: 1, active: null, draft: null, native: null });
  const props = (id: string, name: string) => ({ groups, initialGroup: id, initialDestination: destination(id, name) });
  const { rerender } = render(<FileImport {...props(first, "Articoli")} />);
  expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(first);
  rerender(<FileImport {...props(second, "Coniugazioni")} />);
  expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(second);

  const file = new File(["{}"], "lotto.json", { type: "application/json" });
  let finish!: (buffer: ArrayBuffer) => void;
  Object.defineProperty(file, "arrayBuffer", { value: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }) });
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockImplementation(async () => new Response(JSON.stringify({ errors: [{ path: "$", message: "Il file non è compatibile." }] }), { status: 422 }));
  vi.stubGlobal("fetch", fetcher);
  fireEvent.change(screen.getByLabelText("File JSON"), { target: { files: [file] } });
  rerender(<FileImport {...props(first, "Articoli")} />);
  expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(second);
  finish(new TextEncoder().encode("{}").buffer);
  expect(await screen.findByRole("alert")).toHaveTextContent("Il file non è compatibile.");
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ groupId: second, raw: "{}" });
  expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(second);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    const switchGroup = screen.getByRole("button", { name: "Apri il gruppo richiesto" });
    fireEvent.click(switchGroup);
    expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(second);
    fireEvent.click(switchGroup);
    expect(screen.getByLabelText("Gruppo di destinazione")).toHaveValue(first);
  } finally { confirm.mockRestore(); }
});
