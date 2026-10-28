import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Catalog } from "@/components/catalog";
import { filterCatalog, type CatalogQuiz } from "@/lib/catalog/catalog";
const quizzes: CatalogQuiz[] = [{ slug: "ripasso", title: "Ripasso", description: "Un passo alla volta.", level: "B1", topic: "Grammatica", categories: ["direct-unstressed"], editions: [
  { number: 1, title: "Prima raccolta", questionCount: 30, categories: [] },
  { number: 2, title: "Seconda raccolta", questionCount: 40, categories: [] },
] }];
describe("catalog", () => {
  it("renders public information, Italian labels and independently linked editions", () => {
    render(<Catalog quizzes={quizzes} filters={{}} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Scegli un test");
    expect(screen.getByLabelText("Livello")).toHaveValue("");
    expect(screen.getByLabelText("Argomento")).toHaveValue("");
    expect(screen.getByLabelText("Categoria")).toHaveValue("");
    expect(screen.getByRole("option", { name: "Pronomi diretti atoni" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Versione 1.*30 domande disponibili/ })).toHaveAttribute("href", "/catalogo/ripasso/1");
    expect(screen.getByRole("link", { name: /Versione 2.*40 domande disponibili/ })).toHaveAttribute("href", "/catalogo/ripasso/2");
    expect(screen.queryByRole("button", { name: /Inizia/ })).not.toBeInTheDocument();
  });
  it("combines exact level/topic/category filters without altering the source", () => {
    expect(filterCatalog(quizzes, { level: "B1", topic: "Grammatica", category: "direct-unstressed" })).toEqual(quizzes);
    for (const filters of [{ level: "B2" }, { topic: "Altro" }, { category: "articoli" }]) expect(filterCatalog(quizzes, filters)).toEqual([]);
    expect(quizzes[0].editions).toHaveLength(2);
  });
  it("announces empty filtered results and preserves a clear reset link", () => {
    render(<Catalog quizzes={quizzes} filters={{ level: "B2" }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Nessun test corrisponde ai filtri scelti.");
    expect(screen.getByLabelText("Livello")).toHaveValue("B2");
    expect(screen.getByRole("link", { name: "Rimuovi filtri" })).toHaveAttribute("href", "/catalogo");
  });
  it("handles an empty database without inventing filters", () => {
    render(<Catalog quizzes={[]} filters={{}} />);
    expect(screen.getByRole("status")).toHaveTextContent("Non ci sono ancora test pubblicati.");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
  it("renders arbitrary category IDs as text even when they match object properties", () => {
    render(<Catalog quizzes={[{ ...quizzes[0], categories: ["constructor", "toString"] }]} filters={{}} />);
    expect(screen.getByRole("option", { name: "constructor" })).toHaveTextContent("constructor");
    expect(screen.getByRole("option", { name: "toString" })).toHaveTextContent("toString");
  });
  it("renders imported titles as inert text", () => {
    const { container } = render(<Catalog quizzes={[{ ...quizzes[0], title: "<script>alert(1)</script>" }]} filters={{}} />);
    expect(screen.getByRole("link", { name: "<script>alert(1)</script>" })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
  });
});
