import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Catalog, CategoryVersions, QuizDescription } from "@/components/catalog";
import { catalogCategories, categoryHref, decodeCategoryParam, type CatalogQuiz } from "@/lib/catalog/catalog";
import ExercisesPage from "@/app/esercizi/page";
import CatalogPage from "@/app/catalogo/page";
import { getCatalog } from "@/lib/catalog/queries";
import { categoryPage, catalogCategoryPage } from "@/lib/catalog/pages";
import { permanentRedirect } from "next/navigation";
vi.mock("@/lib/catalog/pages", () => ({ categoryPage: vi.fn(), catalogCategoryPage: vi.fn() }));
vi.mock("@/lib/categories/read", () => ({ getPublicCategorySettings: vi.fn(async () => []) }));
vi.mock("@/lib/catalog/queries", () => ({ getCatalog: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn(), permanentRedirect: vi.fn(() => { throw new Error("redirect"); }) }));
const quiz: CatalogQuiz = { slug: "ripasso", title: "Coniugazione dei verbi", description: "Un passo alla volta.", level: "B1", topic: null, primaryCategory: "conjugation", categories: [], editions: [
  { number: 1, title: "Versione 1", questionCount: 30, categories: [] },
  { number: 2, title: "Versione 2", questionCount: 40, categories: [] },
] };
describe("category-first catalog", () => {
  it("renders the exercise index from the existing server catalog data without an intermediate action", async () => {
    vi.mocked(categoryPage).mockResolvedValueOnce({ quizzes: [quiz], next: null });
    render(await ExercisesPage({}));
    expect(categoryPage).toHaveBeenCalledExactlyOnceWith();
    expect(catalogCategoryPage).not.toHaveBeenCalled();
    expect(getCatalog).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scegli un esercizio");
    expect(screen.getByText("1 argomento")).toBeInTheDocument();
    const row = screen.getByRole("button", { name: "Coniugazione dei verbi 2 gruppi" });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    const groups = screen.getAllByRole("link");
    expect(groups.map(g => g.getAttribute("href"))).toEqual(["/catalogo/ripasso/1", "/catalogo/ripasso/2"]);
    expect(groups[1]).toHaveTextContent("40 domande disponibili");
    groups[0].focus();
    fireEvent.keyDown(groups[0], { key: "Escape" });
    expect(row).toHaveFocus();
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("links straight to the only nonempty group, retaining the group number", () => {
    render(<Catalog quizzes={[{ ...quiz, editions: [{ ...quiz.editions[0], questionCount: 0 }, quiz.editions[1]] }]} />);
    expect(screen.getByRole("link", { name: "Coniugazione dei verbi Prepara il test" })).toHaveAttribute("href", "/catalogo/ripasso/2");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("never infers a sole group from partial results and only resolves the selected category", async () => {
    const partial = { quizzes: [{ ...quiz, editions: [quiz.editions[0]] }], next: "next" };
    vi.mocked(categoryPage).mockResolvedValueOnce(partial).mockResolvedValueOnce(partial);
    vi.mocked(catalogCategoryPage).mockResolvedValueOnce({ ids: ["conjugation", "pronouns"], next: "page2" });
    render(await ExercisesPage({}));
    const row = screen.getByRole("button", { name: "Coniugazione dei verbi Vedi gruppi" });
    expect(screen.getByRole("link", { name: "Altre categorie" })).toHaveAttribute("href", "?cursor=page2");
    expect(screen.queryByText("2 argomenti")).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(await screen.findByRole("link", { name: "Altri gruppi" })).toHaveAttribute("href", "/catalogo/categorie/conjugation?cursor=next");
    expect(categoryPage).toHaveBeenLastCalledWith("conjugation");
    expect(categoryPage).toHaveBeenCalledTimes(2);
    expect(getCatalog).not.toHaveBeenCalled();
  });
  it("recovers from a failed lookup without losing the category cursor", async () => {
    vi.mocked(catalogCategoryPage).mockResolvedValueOnce({ ids: ["conjugation"], next: null });
    vi.mocked(categoryPage).mockRejectedValueOnce(Error("private")).mockResolvedValueOnce({ quizzes: [quiz], next: null });
    render(await ExercisesPage({ searchParams: Promise.resolve({ cursor: "second" }) }));
    expect(catalogCategoryPage).toHaveBeenCalledWith("second");
    expect(categoryPage).not.toHaveBeenCalled();
    const row = screen.getByRole("button");
    fireEvent.click(row);
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare i gruppi");
    expect(screen.queryByText("private")).not.toBeInTheDocument();
    await waitFor(() => expect(row).toHaveAttribute("aria-busy", "false"));
    fireEvent.click(row);
    expect(await screen.findByRole("link", { name: /Gruppo 2/ })).toHaveAttribute("href", "/catalogo/ripasso/2");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Prima pagina" })).toHaveAttribute("href", "/esercizi");
  });
  it("keeps the catalog empty state at the root", async () => {
    vi.mocked(categoryPage).mockResolvedValueOnce({ quizzes: [], next: null });
    render(await ExercisesPage({}));
    expect(screen.getByRole("status")).toHaveTextContent("Non ci sono ancora test pubblicati.");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("lets catalog failures reach the shared route error boundary", async () => {
    vi.mocked(categoryPage).mockRejectedValueOnce(new Error("Non è stato possibile caricare la pagina."));
    await expect(ExercisesPage({})).rejects.toThrow("Non è stato possibile caricare la pagina.");
  });
  it("permanently redirects the legacy catalog index without another data read", () => {
    expect(() => CatalogPage()).toThrow("redirect");
    expect(permanentRedirect).toHaveBeenCalledExactlyOnceWith("/esercizi");
    expect(getCatalog).not.toHaveBeenCalled();
  });
  it.each(["conjugation", "pronouns", "grammar:articoli", "grammar:preposizioni semplici", "grammar:percentuale%3A", "grammar:100%", "grammar:perché"])("encodes and decodes the exact category identity once: %s", (id) => {
    const segment = categoryHref(id).split("/").at(-1)!;
    expect(decodeCategoryParam(segment)).toBe(id);
  });
  it("does not decode a double-encoded colon twice or throw on malformed input", () => {
    expect(decodeCategoryParam("grammar%253Aarticoli")).toBe("grammar%3Aarticoli");
    expect(decodeCategoryParam("%E0%A4%A")).toBeNull();
  });
  it("shows published category destinations without level/category dropdowns or all-category choices", () => {
    render(<Catalog quizzes={[quiz, { ...quiz, slug: "pronomi", primaryCategory: "pronouns" }]} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scegli un esercizio");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Coniugazione dei verbi 2 gruppi" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Pronomi personali — forme semplici 2 gruppi" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Tutti", { exact: true })).not.toBeInTheDocument();
  });
  it.each([false, true])("sorts displayed Italian names and omits descriptions (paged=%s)", paged => {
    const ids = ["conjugation", "pronouns", "grammar:articoli", "grammar:èssere", "grammar:zeta"];
    const settings = [{ category_id: "conjugation", title: "Àltri verbi", description: "Descrizione configurata", updated_at: "2026-11-25T12:00:00Z" }];
    render(<Catalog quizzes={ids.map(primaryCategory => ({ ...quiz, primaryCategory }))} categoryIds={paged ? ids : undefined} settings={settings} />);
    const links = screen.getAllByRole("button");
    expect(links.map(link => link.textContent?.replace(/ 2 gruppi$/, ""))).toEqual(["Àltri verbi", "Articoli", "èssere", "Pronomi personali — forme semplici", "zeta"]);
    for (const link of links) expect(link).toHaveAttribute("aria-expanded", "false");
    for (const link of links) {
      expect(link).not.toHaveAttribute("aria-describedby");
      expect(link.querySelector("p")).toBeNull();
    }
    expect(screen.queryByText("Descrizione configurata")).not.toBeInTheDocument();
    expect(screen.queryByText("Esercizi sugli articoli italiani.")).not.toBeInTheDocument();
  });
  it("groups only nonempty categories, keeping independently numbered editions scoped", () => {
    const groups = catalogCategories([quiz, { ...quiz, slug: "altro" }, { ...quiz, primaryCategory: "pronouns", editions: [] }]);
    expect(groups).toHaveLength(1);
    expect(groups[0].quizzes).toHaveLength(2);
    render(<CategoryVersions quizzes={[quiz]} />);
    expect(screen.getByRole("link", { name: /Coniugazione dei verbi · Gruppo 1.*30 domande/ })).toHaveAttribute("href", "/catalogo/ripasso/1");
    expect(screen.getByRole("link", { name: /Coniugazione dei verbi · Gruppo 2.*40 domande/ })).toHaveAttribute("href", "/catalogo/ripasso/2");
  });
  it("announces an empty catalog without inventing destinations", () => {
    render(<Catalog quizzes={[]} />);
    expect(screen.getByRole("status")).toHaveTextContent("Non ci sono ancora test pubblicati.");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("keeps level informational and uses stored primary category instead of unrelated question badges", () => {
    render(<QuizDescription quiz={{ ...quiz, categories: ["articoli", "direct-unstressed"] }} />);
    expect(screen.getByText("Coniugazione dei verbi · Livello B1")).toBeInTheDocument();
    expect(screen.queryByText("articoli")).not.toBeInTheDocument();
  });
  it("renders imported generic category names as inert plain text", () => {
    const { container } = render(<Catalog quizzes={[{ ...quiz, primaryCategory: "grammar:<script>alert(1)</script>" }]} />);
    expect(screen.getByRole("button", { name: "<script>alert(1)</script> 2 gruppi" })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
  });
});
