import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminCoverageExport } from "@/components/admin-coverage-export";
import { coverageIt as t } from "@/lib/strings/coverage-it";
import { adminIt } from "@/lib/strings/admin-it";

const id = "30000000-0000-4000-8000-000000000001";
const filename = `copertura-${id}-r2-bozza.json`;
const body = JSON.stringify({ format: "italiano-in-pratica/conjugation-coverage", formatVersion: 1,
  group: { id }, sourceRevision: { id: "revision", status: "draft" } }) + "\n";
const headers = { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount(fetcher: typeof fetch) {
  vi.stubGlobal("fetch", fetcher);
  const create = vi.fn(() => "blob:test"); vi.stubGlobal("URL", class extends URL { static createObjectURL = create; static revokeObjectURL = vi.fn(); });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<AdminCoverageExport id={id} category="conjugation" />);
  return { create, click, button: screen.getByRole("button", { name: t.export }) };
}
it("fetches with cookies and validates the response before creating a named download with unchanged JSON", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(body, { headers }));
  const { button, create, click } = mount(fetcher);
  fireEvent.click(button);
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(fetcher).toHaveBeenCalledWith(`/api/admin/editions/${id}/coverage`, expect.objectContaining({ credentials: "same-origin", cache: "no-store", redirect: "error" }));
  expect(create).toHaveBeenCalledOnce();
  expect(create.mock.calls[0]).toHaveLength(1);
  expect(click.mock.instances[0]).toHaveProperty("download", filename);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it.each([[401, adminIt.expired], [403, adminIt.denied], [409, t.conflict], [503, t.unavailable]])("handles HTTP %s before any browser download", async (status, message) => {
  const { button, create, click } = mount(vi.fn().mockResolvedValue(new Response('{"error":"errore"}', { status })));
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(create).not.toHaveBeenCalled(); expect(click).not.toHaveBeenCalled(); expect(button).toBeEnabled();
});
it.each([new Response("<html>Accesso</html>", { headers: { "Content-Type": "text/html" } }),
  new Response('{"error":"errore"}', { headers }), new Response("invalid", { headers })])("rejects invalid successful responses without downloading", async response => {
  const { button, create } = mount(vi.fn().mockResolvedValue(response)); fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(t.unavailable)); expect(create).not.toHaveBeenCalled();
});
it("announces network failures and locks repeated clicks while pending", async () => {
  let reject!: (error: Error) => void;
  const fetcher = vi.fn(() => new Promise<Response>((_resolve, fail) => { reject = fail; }));
  const { button, create } = mount(fetcher); fireEvent.click(button); fireEvent.click(button);
  expect(button).toBeDisabled(); expect(screen.getByRole("status")).toHaveTextContent(t.downloading); expect(fetcher).toHaveBeenCalledOnce();
  await act(async () => reject(new Error("network")));
  expect(screen.getByRole("alert")).toHaveTextContent(t.unavailable); expect(create).not.toHaveBeenCalled(); expect(button).toBeEnabled();
});

it("shows distinct published/draft sources, defaults to published and requests the chosen source", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(body, { headers }));
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("URL", class extends URL { static createObjectURL = vi.fn(() => "blob:test"); static revokeObjectURL = vi.fn(); });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<AdminCoverageExport id={id} category="conjugation" sources={["published", "draft"]} />);
  const select = screen.getByRole("combobox", { name: t.source });
  expect(select).toHaveValue("published");
  expect(screen.getByRole("option", { name: t.published })).toBeInTheDocument();
  fireEvent.change(select, { target: { value: "draft" } });
  fireEvent.click(screen.getByRole("button", { name: t.export }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/admin/editions/${id}/coverage?source=draft`, expect.any(Object)));
});
