import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "conjugation", title: "Nuovo titolo", description: "Nuova descrizione", version: setting.updated_at }) });
    vi.stubGlobal("fetch", fetcher);
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    expect(screen.getByText("conjugation")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Titolo pubblico"), { target: { value: "Nuovo titolo" } });
    fireEvent.change(screen.getByLabelText("Descrizione pubblica"), { target: { value: "Nuova descrizione" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva categoria" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Categoria salvata."));
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ id: "conjugation", title: "Nuovo titolo", description: "Nuova descrizione", version: null });
    fireEvent.click(screen.getByRole("button", { name: "Salva categoria" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetcher.mock.calls[1][1].body).version).toBe(setting.updated_at);
  });
  it.each([409, 403, 503])("shows safe Italian feedback for %i and retains edits", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: "PRIVATE" }) }));
    render(<AdminCategories initial={[categoryDisplay("conjugation")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Salva categoria" }));
    await waitFor(() => expect(screen.getByRole("alert")).not.toBeEmptyDOMElement());
    expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE");
    expect(screen.getByLabelText("Titolo pubblico")).toHaveValue("Coniugazione dei verbi");
  });
});
