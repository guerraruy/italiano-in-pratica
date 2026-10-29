import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import HomePage from "@/app/page";
import Loading from "@/app/loading";
import ErrorPage from "@/app/error";
import NotFound from "@/app/not-found";

describe("Italian application shell", () => {
  it("provides semantic navigation, a skip link and a public catalog entry", () => {
    render(<AppShell><HomePage /></AppShell>);
    expect(screen.getByRole("navigation", { name: "Navigazione principale" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vai al contenuto" })).toHaveAttribute("href", "#contenuto");
    expect(screen.getByRole("main")).toHaveAttribute("id", "contenuto");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Esercitati, impara, migliora.");
    expect(screen.getByRole("region", { name: "Scegli una categoria" })).toHaveTextContent("Non serve un account.");
    expect(screen.getByRole("region").querySelector("a")).toHaveAttribute("href", "/catalogo");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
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
