import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { spawnSync } from "node:child_process";
import { AdminContentExport } from "@/components/admin-content-export";
import { contentExportIt as t } from "@/lib/strings/content-export-it";
import { adminIt } from "@/lib/strings/admin-it";
vi.mock("server-only", () => ({}));
import { createExportZip } from "@/lib/admin/export-zip";
import { readExportZip } from "@/tests/fixtures/export-zip";
const bytes = createExportZip([{ name: "manifest.json", bytes: Buffer.from('{"testo":"È già l’ora."}\n') }]);
const headers = { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="italiano-in-pratica-contenuti-pubblicati.zip"' };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount(fetcher: typeof fetch) {
  vi.stubGlobal("fetch", fetcher);
  const create = vi.fn(() => "blob:test"); vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = vi.fn(); });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<AdminContentExport />); return { create, click, button: screen.getByRole("button", { name: t.title }) };
}
it("produces a ZIP independently readable by Python with valid CRC and exact UTF-8 JSON", () => {
  const check = spawnSync("python3", ["-c", "import sys,io,zipfile,json; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.testzip() is None; assert z.namelist()==['manifest.json']; assert json.loads(z.read('manifest.json'))['testo']=='È già l’ora.'"], { input: bytes });
  expect(check.status, check.stderr.toString()).toBe(0);
  expect(readExportZip(bytes).get("manifest.json")?.toString()).toBe('{"testo":"È già l’ora."}\n');
  expect(() => readExportZip(bytes.subarray(0, -1))).toThrow();
  expect(() => createExportZip([{ name: "../private", bytes: Buffer.alloc(0) }])).toThrow();
  expect(() => createExportZip([{ name: "manifest.json", bytes }, { name: "manifest.json", bytes }])).toThrow();
});
it("downloads exact ZIP bytes with cookies after checking attachment headers, and announces success", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(new Uint8Array(bytes), { headers }));
  const { button, create, click } = mount(fetcher); fireEvent.click(button);
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(fetcher).toHaveBeenCalledWith("/api/admin/content-export", expect.objectContaining({ credentials: "same-origin", cache: "no-store", redirect: "error" }));
  expect(create).toHaveBeenCalledOnce(); expect(click.mock.instances[0]).toHaveProperty("download", "italiano-in-pratica-contenuti-pubblicati.zip");
  expect(screen.getByRole("status")).toHaveTextContent(t.success);
});
it.each([[401, adminIt.expired], [403, adminIt.denied], [409, t.conflict], [413, t.limit], [503, t.unavailable]])("handles %s safely without downloading provider errors", async (status, message) => {
  const { button, create } = mount(vi.fn().mockResolvedValue(new Response("private provider error", { status }))); fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus()); expect(screen.getByRole("alert")).toHaveTextContent(message); expect(create).not.toHaveBeenCalled();
});
it.each([new Response("<html>login</html>"), new Response("invalid ZIP", { headers })])("rejects malformed success responses", async response => {
  const { button, create } = mount(vi.fn().mockResolvedValue(response)); fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(t.unavailable)); expect(create).not.toHaveBeenCalled();
});
it("locks repeated requests, announces pending, preserves the page and recovers from network failure", async () => {
  let reject!: (error: Error) => void;
  const fetcher = vi.fn(() => new Promise<Response>((_resolve, fail) => { reject = fail; }));
  const { button, create } = mount(fetcher); fireEvent.click(button); fireEvent.click(button);
  expect(button).toBeDisabled(); expect(screen.getByRole("status")).toHaveTextContent(t.pending); expect(fetcher).toHaveBeenCalledOnce();
  await act(async () => reject(new Error("network"))); expect(button).toBeEnabled(); expect(create).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveFocus();
});
