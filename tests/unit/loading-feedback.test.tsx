import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import PageLink from "@/components/page-link";
import { NavigationFeedback, RouteLoading, useFeedbackRouter } from "@/components/navigation-feedback";
import { Spinner } from "@/components/loading-indicator";
import HistoryLoading from "@/app/account/attivita/loading";
import ProgressLoading from "@/app/account/progressi/loading";

const link = vi.hoisted(() => ({ pending: false }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/link", async importOriginal => ({
  ...await importOriginal<typeof import("next/link")>(),
  useLinkStatus: () => link,
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { link.pending = false; });

it("keeps feedback out of the link name and clears it on interruption and unmount", () => {
  const view = (showLink = true) => <NavigationFeedback>
    {showLink && <PageLink href="/teoria" prefetch={false}>Teoria</PageLink>}
  </NavigationFeedback>;
  const { rerender, unmount } = render(view());
  const status = screen.getByRole("status");
  expect(status).toBeEmptyDOMElement();
  link.pending = true;
  rerender(view());
  expect(screen.getByRole("link", { name: "Teoria" })).toHaveAttribute("href", "/teoria");
  expect(status).toHaveTextContent("Caricamento in corso");
  expect(status.closest("a")).toBeNull();
  link.pending = false;
  rerender(view());
  expect(status).toBeEmptyDOMElement();
  link.pending = true;
  rerender(view());
  rerender(view(false));
  expect(status).toBeEmptyDOMElement();
  unmount();
  expect(screen.queryByRole("status")).toBeNull();
});

it("keeps a single visual indicator when the streamed fallback takes over from the link", () => {
  const view = (showFallback = false) => <NavigationFeedback>
    <PageLink href="/account/attivita">Le mie attività</PageLink>
    {showFallback && <RouteLoading label="Caricamento delle attività…" />}
  </NavigationFeedback>;
  link.pending = true;
  const { container, rerender } = render(view());
  const indicator = container.querySelector(".page-loading");
  expect(indicator).toHaveTextContent("Caricamento in corso");
  rerender(view(true));
  expect(screen.getByRole("status")).toHaveTextContent("Caricamento delle attività");
  expect(container.querySelectorAll(".page-loading")).toHaveLength(1);
  expect(container.querySelector(".page-loading")).toBe(indicator);
  link.pending = false;
  rerender(view(true));
  expect(container.querySelector(".page-loading")).toBe(indicator);
  rerender(view());
  expect(indicator).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it("keeps imperative navigation pending until the transition completes", async () => {
  let finish!: () => void;
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  router.push.mockReturnValueOnce(waiting);
  function TestAction() {
    const nav = useFeedbackRouter();
    return <button onClick={() => nav.push("/teoria")}>Apri</button>;
  }
  render(<NavigationFeedback><TestAction /></NavigationFeedback>);
  act(() => screen.getByRole("button").click());
  expect(router.push).toHaveBeenCalledWith("/teoria");
  expect(screen.getByRole("status")).toHaveTextContent("Caricamento in corso");
  await act(async () => { finish(); await waiting; });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});

it.each([HistoryLoading, ProgressLoading])("keeps the existing Italian account status and one decorative ring", Loading => {
  const { container } = render(<Loading />);
  expect(screen.getByRole("status")).toHaveTextContent("Caricamento delle attività");
  expect(container.querySelectorAll(".loading-ring[aria-hidden=true]")).toHaveLength(1);
});

it("does not rename the busy button or introduce a second status", () => {
  function Action() {
    const [busy, setBusy] = useState(false);
    return <button onClick={() => setBusy(true)} disabled={busy}>{busy && <Spinner />}Salva</button>;
  }
  render(<Action />);
  const button = screen.getByRole("button");
  act(() => button.click());
  expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
  expect(screen.queryByRole("status")).toBeNull();
});
