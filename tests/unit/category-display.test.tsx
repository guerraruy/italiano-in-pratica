import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, afterEach } from "vitest";
import { categoryDisplay, categoryInputSchema, type CategorySetting } from "@/lib/categories/display";
import { AdminCategories } from "@/components/admin-categories";
import { Catalog } from "@/components/catalog";
import { categoryHref, decodeCategoryParam, type CatalogQuiz } from "@/lib/catalog/catalog";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { createClient } from "@/lib/supabase/server";
import { getPublicCategorySettings } from "@/lib/categories/read";
const setting: CategorySetting = { category_id: "conjugation", title: "Coniugazioni verbali", description: "Descrizione nuova.", updated_at: "2026-11-14T12:00:00.000001+00:00" };
const quiz: CatalogQuiz = { slug: "ripasso", title: "Titolo originale", primaryCategory: "conjugation", description: null, level: null, topic: null, categories: [], editions: [{ number: 1, title: "Gruppo 1", questionCount: 6, categories: [] }] };
afterEach(() => vi.unstubAllGlobals());
describe("category-display", () => {
  it("uses settings by exact ID and keeps empty description intentional", () => {
    expect(categoryDisplay("conjugation", [setting])).toMatchObject({ title: setting.title, description: setting.description });
    expect(categoryDisplay("conjugation", [{ ...setting, description: "" }]).description).toBe("");
    expect(categoryDisplay("conjugation").title).toBe("Coniugazione dei verbi");
    expect(categoryDisplay("pronouns").description).toContain("pronomi");
    expect(categoryDisplay("grammar:nuova")).toMatchObject({ title: "nuova", description: "", version: null });
    expect(categoryDisplay("constructor").description).toBe("");
  });
  it.each(["grammar:congiuntivo-che-di-infinito", "conjugation", "grammar:preposizioni", "pronouns", "grammar:100%", "grammar:perché"])("keeps route identity for %s", id => {
    expect(decodeCategoryParam(categoryHref(id).split("/").at(-1)!)).toBe(id);
    expect(categoryDisplay(id, [setting]).id).toBe(id);
  });
  it.each([{ title: "" }, { title: "   " }, { title: "a".repeat(201) }, { description: "a".repeat(1001) }, { version: "forged" }, { role: "admin" }, { id: "" }])("rejects invalid input %j", extra => {
    expect(categoryInputSchema.safeParse({ id: "conjugation", title: "Titolo", description: "", version: null, ...extra }).success).toBe(false);
  });
  it("trims display fields with bounded accepted input", () => {
    expect(categoryInputSchema.parse({ id: "conjugation", title: " Titolo ", description: " testo ", version: null })).toMatchObject({ title: "Titolo", description: "testo" });
  });
  it("displays configured inert text without changing category/group routes or content", () => {
    const before = JSON.stringify(quiz);
    const { container } = render(<Catalog quizzes={[quiz]} settings={[{ ...setting, title: "<script>nuovo</script>" }]} />);
    expect(screen.getByRole("link", { name: "<script>nuovo</script> Prepara il test" })).toHaveAttribute("href", "/catalogo/ripasso/1");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector(".category-list")).toHaveClass("divide-y");
    expect(container.querySelector(".category-row")).toHaveClass("w-full", "min-h-12");
    expect(screen.queryByText(setting.description)).not.toBeInTheDocument();
    expect(JSON.stringify(quiz)).toBe(before);
  });
  it("falls back when the settings table is unavailable or contains malformed metadata", async () => {
    vi.mocked(createClient).mockResolvedValue({ from: () => { throw new Error("PRIVATE"); } } as never);
    expect(await getPublicCategorySettings()).toEqual([]);
    vi.mocked(createClient).mockResolvedValue({ from: () => ({ select: () => ({ order: () => ({ range: async () => ({ data: [{ ...setting, title: "" }], error: null }) }) }) }) } as never);
    expect(await getPublicCategorySettings()).toEqual([]);
  });
  it("edits and saves only presentation and advances the version for a subsequent save", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ id: "conjugation", title: "Nuovo titolo", description: "Nuova descrizione", version: setting.updated_at }))
      .mockResolvedValueOnce(Response.json({ id: "conjugation", title: "Secondo titolo", description: "Nuova descrizione", version: "2026-11-14T12:01:00Z" }));
    vi.stubGlobal("fetch", fetcher);
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    const opener = screen.getByRole("button", { name: /Modifica · Coniugazione/ });
    await userEvent.click(opener);
    expect(screen.getByRole("dialog", { name: "Modifica categoria" })).toBeVisible();
    expect(screen.getByLabelText("Titolo pubblico")).toHaveFocus();
    expect(screen.getByText("conjugation")).not.toBeVisible();
    await userEvent.click(screen.getByText("Dettagli tecnici"));
    expect(screen.getByText("conjugation")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Titolo pubblico"), { target: { value: "Nuovo titolo" } });
    fireEvent.change(screen.getByLabelText("Descrizione pubblica"), { target: { value: "Nuova descrizione" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Categoria salvata."));
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ id: "conjugation", title: "Nuovo titolo", description: "Nuova descrizione", version: null });
    const updated = screen.getByRole("button", { name: "Modifica · Nuovo titolo" });
    expect(updated).toHaveFocus();
    await userEvent.click(updated);
    expect(screen.getByLabelText("Titolo pubblico")).toHaveValue("Nuovo titolo");
    fireEvent.change(screen.getByLabelText("Titolo pubblico"), { target: { value: "Secondo titolo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(await screen.findByRole("heading", { name: "Secondo titolo" })).toBeVisible();
    expect(JSON.parse(fetcher.mock.calls[1][1].body).version).toBe(setting.updated_at);
  });
  it.each([409, 403, 503])("shows safe Italian feedback for %i and retains edits", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: "PRIVATE" }) }));
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    await userEvent.click(screen.getByRole("button", { name: /Modifica · Coniugazione/ }));
    fireEvent.change(screen.getByLabelText("Titolo pubblico"), { target: { value: "Titolo da conservare" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(status === 409 ? /La categoria è cambiata/ : status === 403 ? /Non hai i permessi/ : /Salvataggio non confermato/);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    expect(screen.getByLabelText("Titolo pubblico")).toHaveValue("Titolo da conservare");
  });
  it("explains a missing required title in Italian and does not send the form", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    await userEvent.click(screen.getByRole("button", { name: /Modifica · Coniugazione/ }));
    fireEvent.change(screen.getByLabelText("Titolo pubblico"), { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Inserisci un titolo da 1 a 200 caratteri");
    expect(screen.getByRole("alert")).toHaveFocus();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("only updates the selected row on confirmation and returns focus to search if the row leaves the filter", async () => {
    const updated = { id: "grammar:pronomi", title: "Pronomi", description: "Esercizi sui pronomi.", version: setting.updated_at };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(updated)));
    render(<AdminCategories initial={[
      { ...updated, description: "", version: null },
      { ...categoryDisplay("conjugation"), title: "Àrticoli", description: "Pronomi a confronto" },
    ]} />);
    const search = screen.getByRole("searchbox", { name: "Cerca una categoria" });
    await userEvent.type(search, "pronomi");
    expect(screen.getAllByRole("heading").map(node => node.textContent)).toEqual(["Àrticoli", "Pronomi"]);
    await userEvent.click(screen.getByRole("button", { name: "Senza descrizione 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Modifica · Pronomi" }));
    fireEvent.change(screen.getByLabelText("Descrizione pubblica"), { target: { value: updated.description } });
    fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
    expect(await screen.findByText("Nessuna categoria corrisponde alla ricerca o ai filtri.")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("La categoria non rientra più nei filtri attivi.");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("pronomi");
    expect(screen.getByRole("button", { name: "Senza descrizione 0" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getAllByRole("heading").map(node => node.textContent)).toEqual(["Àrticoli", "Pronomi"]);
    expect(screen.getByText("Pronomi a confronto")).toBeVisible();
  });
  it("blocks duplicate submissions and dismissal in flight, then rejects a mismatched response", async () => {
    let respond!: (response: Response) => void;
    const fetcher = vi.fn().mockReturnValue(new Promise<Response>(resolve => { respond = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    await userEvent.click(screen.getByRole("button", { name: /Modifica · Coniugazione/ }));
    const dialog = screen.getByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Salva modifiche" });
    const form = save.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(within(dialog).getByRole("button", { name: "Annulla" })).toBeDisabled();
    expect(fetcher).toHaveBeenCalledTimes(1);
    respond(Response.json({ id: "pronouns", title: "Titolo nuovo", description: "", version: setting.updated_at }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Salvataggio non confermato.");
    expect(dialog).toBeVisible();
    expect(screen.getByLabelText("Titolo pubblico")).toHaveValue("Coniugazione dei verbi");
  });
});
