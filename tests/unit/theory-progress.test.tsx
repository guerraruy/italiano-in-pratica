import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LessonProgress } from "@/components/theory-progress";
import { TheoryNavigation } from "@/components/theory-navigation";
import { buildTheoryNavigation } from "@/lib/theory/navigation";
import { theoryKey } from "@/lib/theory/progress";

const check = () => screen.getByRole("checkbox", { name: "Lezione studiata" });
const choose = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const stored = () => JSON.parse(localStorage.getItem(theoryKey) ?? "{}");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.removeItem(theoryKey);
});

it("never marks on open and changes just the selected lesson across reloads", () => {
  localStorage.setItem(theoryKey, '{"altra":"review"}');
  const view = render(<LessonProgress source="guest" slug="prima" />);
  expect(check()).not.toBeChecked();
  expect(stored()).toEqual({ altra: "review" });
  fireEvent.click(check());
  expect(stored().prima).toBe("studied");
  fireEvent.click(check());
  choose(/Da consolidare/);
  expect(check()).toBeChecked();
  expect(stored().prima).toBe("practice");
  view.unmount();
  render(<LessonProgress source="guest" slug="prima" />);
  expect(screen.getByRole("button", { name: /Da consolidare/ })).toHaveAttribute("aria-pressed", "true");
  choose(/Acquisita/);
  expect(stored().prima).toBe("mastered");
  choose(/Rimuovi valutazione/);
  expect(check()).toHaveFocus();
  expect(check()).toBeChecked();
  expect(stored().prima).toBe("studied");
  choose(/Da ripassare/);
  fireEvent.click(check());
  expect(stored()).toEqual({ altra: "review" });
});

it("combines cross-topic review with search and counts published lessons only", () => {
  const nodes = buildTheoryNavigation([
    { title: "Essere", slug: "essere", folders: ["verbi", "ausiliari"] },
    { title: "Avere", slug: "avere", folders: ["verbi"] },
    { title: "Pronomi", slug: "pronomi" }, { title: "Uso", slug: "uso" }, { title: "Aggettivi", slug: "aggettivi" },
  ]);
  localStorage.setItem(theoryKey, JSON.stringify({
    essere: "review", avere: "mastered", pronomi: "practice", uso: "studied", rimossa: "review",
  }));
  render(<TheoryNavigation nodes={nodes} identity={{ source: "guest" }} />);
  expect(screen.getByText("4 lezioni studiate su 5")).toBeVisible();
  expect(screen.getByRole("button", { name: "Verbi" })).toHaveAccessibleDescription("2 lezioni, 2 studiate");
  choose(/Ripasso \(2\)/);
  expect(screen.getAllByRole("link")).toHaveLength(2);
  expect(screen.getByRole("link", { name: "Pronomi" })).toHaveAccessibleDescription("Da consolidare");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ausiliari" } });
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Essere" })).toHaveAccessibleDescription("Da ripassare");
  localStorage.setItem(theoryKey, '{"essere":"mastered"}');
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: theoryKey })); });
  expect(screen.getByText("1 lezione studiata su 5")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
  choose(/Mostra tutte/);
  expect(screen.getByRole("link", { name: "Uso" })).toHaveAccessibleDescription("Da studiare");
});

it("avoids overwriting a newer browser mark and clears the final entry", () => {
  render(<LessonProgress source="guest" slug="prima" />);
  localStorage.setItem(theoryKey, '{"prima":"review"}');
  choose(/Acquisita/);
  expect(stored().prima).toBe("review");
  expect(screen.getByRole("alert")).toHaveTextContent(/cambiati/);
  fireEvent.click(check());
  expect(localStorage.getItem(theoryKey)).toBeNull();
});

it("leaves guest data untouched for restricted accounts and corrupted storage", () => {
  localStorage.setItem(theoryKey, '{"prima":"review"}');
  const view = render(<LessonProgress source="session" slug="prima" />);
  expect(check()).not.toBeChecked();
  choose(/Acquisita/);
  expect(stored().prima).toBe("review");
  view.unmount();
  localStorage.setItem(theoryKey, "invalid");
  render(<LessonProgress source="guest" slug="prima" />);
  expect(screen.getByRole("alert")).toHaveTextContent(/solo in questa pagina/);
  choose(/Da ripassare/);
  expect(check()).toBeChecked();
  expect(localStorage.getItem(theoryKey)).toBe("invalid");
});

it("pins the active account and reloads after conflicts without overwriting guest data", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ prima: "review" }))
    .mockResolvedValueOnce(Response.json({}, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ prima: "practice" }))
    .mockResolvedValueOnce(Response.json({ prima: "mastered" }));
  vi.stubGlobal("fetch", fetcher);
  render(<LessonProgress source="account" owner="owner" slug="prima" />);
  await waitFor(() => expect(check()).toBeChecked());
  choose(/Acquisita/);
  expect(await screen.findByRole("alert")).toHaveTextContent(/cambiati/);
  expect(fetcher.mock.calls[1][1].headers["X-Study-Owner"]).toBe("owner");
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ slug: "prima", expected: "review", state: "mastered" });
  choose(/Acquisita/);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(JSON.parse(fetcher.mock.calls[3][1].body).expected).toBe("practice");
  expect(stored()).toEqual({});
});

it("never borrows a guest mark on a failed account read", async () => {
  localStorage.setItem(theoryKey, '{"prima":"review"}');
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error()));
  render(<LessonProgress source="account" owner="owner" slug="prima" />);
  expect(await screen.findByRole("alert")).toHaveTextContent(/non disponibili/);
  expect(check()).toBeDisabled();
  expect(check()).not.toBeChecked();
});
