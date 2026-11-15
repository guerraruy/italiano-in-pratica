import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Catalog, CategoryVersions, QuizDescription } from "@/components/catalog";
import { catalogCategories, categoryHref, decodeCategoryParam, type CatalogQuiz } from "@/lib/catalog/catalog";
import HomePage from "@/app/page";
import CatalogPage from "@/app/catalogo/page";
import { getCatalog } from "@/lib/catalog/queries";
import { permanentRedirect } from "next/navigation";
vi.mock("@/lib/catalog/pages", () => ({ catalogCategoryPage: vi.fn(async () => null) }));
vi.mock("@/lib/categories/read", () => ({ getPublicCategorySettings: vi.fn(async () => []) }));
vi.mock("@/lib/catalog/queries", () => ({ getCatalog: vi.fn() }));
vi.mock("next/navigation", () => ({ permanentRedirect: vi.fn(() => { throw new Error("redirect"); }) }));
const quiz: CatalogQuiz = { slug: "ripasso", title: "Coniugazione dei verbi", description: "Un passo alla volta.", level: "B1", topic: null, primaryCategory: "conjugation", categories: [], editions: [
  { number: 1, title: "Versione 1", questionCount: 30, categories: [] },
  { number: 2, title: "Versione 2", questionCount: 40, categories: [] },
] };
describe("category-first catalog", () => {
  it("renders the root from the existing server catalog data without an intermediate action", async () => {
    vi.mocked(getCatalog).mockResolvedValue([quiz]);
    render(await HomePage());
    expect(getCatalog).toHaveBeenCalledExactlyOnceWith();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scegli una categoria");
    expect(screen.getByText("Seleziona un argomento e inizia a esercitarti. Non serve un account.")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Coniugazione dei verbi" })).toHaveAttribute("href", "/catalogo/categorie/conjugation");
    expect(screen.queryByRole("link", { name: "Catalogo" })).not.toBeInTheDocument();
  });
  it("keeps the catalog empty state at the root", async () => {
    vi.mocked(getCatalog).mockResolvedValue([]);
    render(await HomePage());
    expect(screen.getByRole("status")).toHaveTextContent("Non ci sono ancora test pubblicati.");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("lets catalog failures reach the shared route error boundary", async () => {
    vi.mocked(getCatalog).mockRejectedValue(new Error("Non è stato possibile caricare la pagina."));
    await expect(HomePage()).rejects.toThrow("Non è stato possibile caricare la pagina.");
  });
  it("permanently redirects the legacy catalog index without another data read", () => {
    expect(() => CatalogPage()).toThrow("redirect");
    expect(permanentRedirect).toHaveBeenCalledExactlyOnceWith("/");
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
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scegli una categoria");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Coniugazione dei verbi" })).toHaveAttribute("href", "/catalogo/categorie/conjugation");
    expect(screen.getByRole("link", { name: "Pronomi personali — forme semplici" })).toHaveAttribute("href", "/catalogo/categorie/pronouns");
    expect(screen.queryByText("Tutti", { exact: true })).not.toBeInTheDocument();
  });
  it("renders conservative descriptions by stable ID and omits unknown-category copy", () => {
    render(<Catalog quizzes={[quiz, { ...quiz, primaryCategory: "pronouns" }, { ...quiz, primaryCategory: "grammar:articoli" }, { ...quiz, primaryCategory: "grammar:" + "Categoria futura ".repeat(15) }, { ...quiz, primaryCategory: "constructor" }]} />);
    expect(screen.getByText("Allenati con i tempi e le forme verbali.")).toBeInTheDocument();
    expect(screen.getByText("Esercizi sull’uso dei pronomi italiani.")).toBeInTheDocument();
    expect(screen.getByText("Esercizi sugli articoli italiani.")).toBeInTheDocument();
    expect(screen.queryByText(/riflessivi/)).not.toBeInTheDocument();
    const unknown = screen.getByRole("link", { name: /Categoria futura/ });
    expect(unknown).not.toHaveAttribute("aria-describedby");
    expect(unknown.querySelector("p")).toBeNull();
    expect(screen.getByRole("link", { name: "constructor" }).querySelector("p")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(screen.getByRole("link", { name: "Pronomi personali — forme semplici" })).toHaveAccessibleDescription("Esercizi sull’uso dei pronomi italiani.");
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
    expect(screen.getByRole("link", { name: "<script>alert(1)</script>" })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
  });
});
