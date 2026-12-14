import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin-dashboard";
import { AdminSections } from "@/components/admin-sections";

const { usePathname, router } = vi.hoisted(() => ({ router: { refresh: vi.fn() }, usePathname: vi.fn(() => "/admin") }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname }));

const published = { number: 1, id: "p", visibility: "published" as const, displayName: null, hasDraft: false, draftId: null };
const quizzes = [
  { id: "q", title: "Quantità", category: "grammar:Nomi e aggettivi", editions: [
    published, { ...published, number: 2, id: "d", displayName: "Ripasso", hasDraft: true, draftId: "draft" },
    { ...published, number: 3, id: "a", visibility: "archived" as const, hasDraft: true, draftId: "prior" },
    { ...published, number: 4, id: "u", visibility: "unpublished" as const },
  ] },
  { id: "empty", title: "Articoli", category: "grammar:articoli", editions: [] },
];

it("keeps visibility and draft status independent and routes to the exact group", async () => {
  const user = userEvent.setup();
  render(<AdminDashboard quizzes={quizzes}/>);
  const [first, second, archived, inactive] = screen.getAllByRole("article").map(node => within(node));
  expect(first.getByRole("link", { name: "Aggiungi domande" })).toHaveAttribute("href", "/admin/importa?gruppo=p");
  expect(second.getByText("Pubblicato")).toBeVisible();
  expect(second.getByText("Bozza")).toBeVisible();
  expect(second.getByRole("link", { name: "Continua la bozza" })).toHaveAttribute("href", "/admin/importa?gruppo=d");
  expect(archived.getByText("Archiviato")).toBeVisible();
  expect(inactive.getByText("Non pubblicato")).toBeVisible();
  for (const row of [archived, inactive]) expect(row.queryByRole("link")).toBeNull();
  const button = second.getByRole("button", { name: /Altre azioni/ });
  await user.click(button);
  expect(second.getByRole("link", { name: "Gestisci gruppo" })).toHaveAttribute("href", "/admin/versioni/d/gestione");
  expect(second.getByRole("link", { name: "Cronologia delle revisioni" })).toHaveAttribute("href", "/admin/versioni/d/revisioni");
  expect(second.getByRole("link", { name: "Anteprima della bozza" })).toHaveAttribute("href", "/admin/bozze/draft");
  expect(second.queryByText("Scarta bozza")).toBeNull();
  await user.tab();
  await user.keyboard("{Escape}");
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-expanded", "false");
  await user.click(archived.getByRole("button"));
  expect(archived.getByRole("link", { name: "Anteprima della bozza" })).toHaveAttribute("href", "/admin/bozze/prior");
  await user.click(screen.getByRole("searchbox"));
  expect(archived.getByRole("button")).toHaveAttribute("aria-expanded", "false");
});

it("filters locally by title, category, number and display name, including empty states", async () => {
  const user = userEvent.setup();
  render(<AdminDashboard quizzes={quizzes}/>);
  expect(screen.getByText("Nessun gruppo disponibile.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Tutti 4" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Con bozza 2" }));
  expect(screen.getAllByRole("article")).toHaveLength(2);
  const search = screen.getByRole("searchbox");
  await user.type(search, "quantita nomi gruppo 2 ripasso");
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Continua la bozza" })).toHaveAttribute("href", "/admin/importa?gruppo=d");
  await user.type(search, " xyz");
  expect(screen.getByText("Nessun risultato.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Azzera filtri" }));
  expect(screen.getAllByRole("article")).toHaveLength(5);
  expect(search).toHaveValue("");
  expect(screen.getByRole("button", { name: "Tutti 4" })).toHaveFocus();
});

it("retains protected export guidance and sign-out inside Altro", async () => {
  const user = userEvent.setup();
  render(<><AdminSections /><AdminDashboard quizzes={[]}/></>);
  expect(screen.getByText("Non ci sono ancora test.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Esci" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Altro" }));
  expect(screen.getByRole("button", { name: "Esci" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Esporta contenuti pubblicati" })).toBeVisible();
  expect(screen.getByText(/ZIP è riservato/)).toBeVisible();
});

it.each([
  ["/admin", "Test e gruppi"], ["/admin/categorie", "Categorie"], ["/admin/studenti", "Studenti"],
])("marks only the %s link as current", (href, label) => {
  usePathname.mockReturnValue(href);
  render(<AdminSections />);
  const nav = within(screen.getByRole("navigation", { name: "Amministrazione" }));
  expect(nav.getAllByRole("link")).toHaveLength(3);
  expect(nav.getAllByRole("link", { current: "page" })).toEqual([nav.getByRole("link", { name: label })]);
  expect(nav.getByRole("link", { name: label })).toHaveAttribute("href", href);
});

const actionable = [{ ...quizzes[0], editions: [{ ...quizzes[0].editions[1], canDiscard: true }] }];
const details = {
  draftId: "draft", groupId: "d", activeId: "active", version: "version", name: "Ripasso", number: 4,
  count: 1770, changes: { added: 1, modified: 2, removed: 3 },
};

it("uses the reviewed draft identity once, blocks pending cancellation and refreshes the filtered dashboard", async () => {
  const user = userEvent.setup();
  const response = Promise.withResolvers<Response>();
  const request = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(details)).mockReturnValueOnce(response.promise);
  const { rerender } = render(<AdminDashboard quizzes={actionable} />);
  const search = screen.getByRole("searchbox");
  await user.type(search, "Ripasso");
  await user.click(screen.getByRole("button", { name: "Con bozza 1" }));
  await user.click(screen.getByRole("button", { name: /Altre azioni/ }));
  await user.click(screen.getByRole("button", { name: "Scarta bozza" }));
  const modal = screen.getByRole("dialog");
  expect(await within(modal).findByText(/Modificate: 2/)).toBeVisible();
  expect(within(modal).getByText("Annulla")).toHaveFocus();
  await user.dblClick(within(modal).getByText("Scarta bozza"));
  modal.dispatchEvent(new Event("cancel", { cancelable: true }));
  expect(within(modal).getByText("Eliminazione in corso…")).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({ draftId: "draft", activeId: "active", version: "version" });
  response.resolve(Response.json({ discarded: "draft" }));
  await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  rerender(<AdminDashboard quizzes={[{ ...quizzes[0], editions: [{ ...published, displayName: "Ripasso" }] }]} />);
  expect(screen.getByText(/Bozza scartata/)).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(search).toHaveValue("Ripasso");
  expect(screen.getByRole("button", { name: "Con bozza 0" })).toHaveAttribute("aria-pressed", "true");
  await user.click(screen.getByRole("button", { name: "Tutti 1" }));
  expect(screen.getByText("Aggiungi domande")).toBeVisible();
});

it.each([409, 503])("refreshes without assuming success on HTTP %i", async status => {
  const user = userEvent.setup();
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(details)).mockResolvedValueOnce(new Response(null, { status }));
  render(<AdminDashboard quizzes={actionable} />);
  await user.click(screen.getByRole("button", { name: /Altre azioni/ }));
  await user.click(screen.getByRole("button", { name: "Scarta bozza" }));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText(/Modificate: 2/);
  await user.click(dialog.getByText("Scarta bozza"));
  expect(await screen.findByRole("alert")).toHaveTextContent(status === 409 ? "La bozza è cambiata" : "Esito non confermato");
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(screen.getByText("Continua la bozza")).toBeVisible();
});
