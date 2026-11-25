import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import Loading from "@/app/loading";
import ErrorPage from "@/app/error";
import NotFound from "@/app/not-found";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

describe("Italian application shell", () => {
  it("provides semantic navigation, a skip link and a public catalog entry", () => {
    render(<AppShell><h1>Scegli un esercizio</h1></AppShell>);
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vai al contenuto" })).toHaveAttribute("href", "#contenuto");
    expect(screen.getByRole("main")).toHaveAttribute("id", "contenuto");
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Italiano in Pratica" })).toHaveAttribute("href", "/");
    expect(within(header).getAllByRole("link")).toHaveLength(5);
    const navigation = screen.getByRole("navigation");
    expect(within(navigation).getAllByRole("link")).toHaveLength(4);
    expect(within(navigation).getAllByRole("link").map(link => link.textContent)).toEqual(["Esercizi", "Studia le coniugazioni", "Teoria", "Amministrazione"]);
    expect(within(navigation).getByRole("link", { name: "Esercizi" })).toHaveAttribute("href", "/");
    expect(within(navigation).getByRole("link", { name: "Teoria" })).toHaveAttribute("href", "/teoria");
    expect(within(navigation).getByRole("link", { name: "Amministrazione" })).toHaveAttribute("href", "/admin");
    expect(within(header).queryByRole("link", { name: "Pagina iniziale" })).not.toBeInTheDocument();
    expect(within(header).queryByRole("link", { name: "Catalogo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    ["/", "Esercizi"], ["/catalogo/categorie/conjugation", "Esercizi"],
    ["/studia/coniugazioni", "Studia le coniugazioni"], ["/teoria/argomento", "Teoria"],
    ["/admin", "Amministrazione"], ["/privacy", null],
  ])("marks only the matching navigation on %s", (pathname, label) => {
    route.pathname = pathname;
    render(<AppShell>Contenuto</AppShell>);
    const current = screen.getAllByRole("link").filter(link => link.getAttribute("aria-current") === "page");
    expect(current.map(link => link.textContent)).toEqual(label ? [label] : []);
  });

  it("announces loading politely in Italian", () => {
    render(<Loading />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(within(screen.getByRole("status")).getByRole("heading")).toHaveTextContent("Caricamento in corso");
  });

  it("announces a safe error and lets the learner retry with the keyboard", async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    render(<ErrorPage error={new Error("PRIVATE_PROVIDER_DETAIL")} reset={reset} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Qualcosa non ha funzionato");
    expect(screen.queryByText(/PRIVATE_PROVIDER_DETAIL/)).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole("button", { name: "Riprova" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Torna alla pagina iniziale" })).toHaveAttribute("href", "/");
  });

  it("offers a working destination for a missing page", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pagina non trovata");
    expect(screen.getByRole("link", { name: "Torna alla pagina iniziale" })).toHaveAttribute("href", "/");
  });
});
