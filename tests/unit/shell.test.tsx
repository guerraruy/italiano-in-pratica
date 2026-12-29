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
    const labels = ["Teoria", "Studia le coniugazioni", "Esercizi", "Amministrazione"];
    within(navigation).getAllByRole("link").forEach((link, index) => expect(link).toHaveAccessibleName(labels[index]));
    expect(within(navigation).getByRole("link", { name: "Esercizi" })).toHaveAttribute("href", "/esercizi");
    expect(within(navigation).getByRole("link", { name: "Teoria" })).toHaveAttribute("href", "/teoria");
    expect(within(navigation).getByRole("link", { name: "Amministrazione" })).toHaveAttribute("href", "/admin");
    expect(within(header).queryByRole("link", { name: "Pagina iniziale" })).not.toBeInTheDocument();
    expect(within(header).queryByRole("link", { name: "Catalogo" })).not.toBeInTheDocument();
    expect(within(navigation).getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
  });

  it("uses one account disclosure and closes on Escape, outside interaction and navigation", async () => {
    const user = userEvent.setup();
    render(<AppShell><button type="button">Prova</button></AppShell>);
    const menu = screen.getByRole("button", { name: "Menu" });
    const admin = screen.getByRole("link", { name: "Amministrazione" });
    expect(document.getElementById(menu.getAttribute("aria-controls")!)).toContainElement(admin);
    await user.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
    await user.tab();
    expect(admin).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(menu).toHaveFocus();
    expect(menu).toHaveAttribute("aria-expanded", "false");
    await user.click(menu);
    await user.click(screen.getByText("Prova"));
    expect(menu).toHaveAttribute("aria-expanded", "false");
    await user.click(menu);
    await user.tab({ shift: true });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    await user.click(menu);
    admin.addEventListener("click", event => event.preventDefault(), { once: true });
    await user.click(admin);
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    ["/", "Teoria"], ["/teoria", "Teoria"], ["/esercizi", "Esercizi"], ["/catalogo/categorie/conjugation", "Esercizi"],
    ["/studia/coniugazioni", "Studia le coniugazioni"], ["/teoria/argomento", "Teoria"],
    ["/admin", "Amministrazione"], ["/privacy", null],
  ])("marks only the matching navigation on %s", (pathname, label) => {
    route.pathname = pathname;
    render(<AppShell>Contenuto</AppShell>);
    const current = screen.getAllByRole("link").filter(link => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(label ? 1 : 0);
    if (label) expect(current[0]).toHaveAccessibleName(label);
  });

  it("announces loading politely in Italian", () => {
    render(<Loading />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("status")).toHaveTextContent("Caricamento in corso");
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
