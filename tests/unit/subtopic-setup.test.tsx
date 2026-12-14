import Link from "@/components/page-link";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SelectivePractice } from "@/components/selective-practice";
vi.mock("server-only", () => ({}));
import { inventory } from "@/lib/question-storage/retrieval";

const editionId = "30000000-0000-4000-8000-000000000001";
const publicationToken = "40000000-0000-4000-8000-000000000001";
afterEach(() => vi.unstubAllGlobals());

it("preserves the chosen duration and never prepares an empty selection or displays technical IDs", async () => {
  const requests: { filters: { subtopic?: string[] }; attemptSize: number | "all" }[] = [];
  const user = userEvent.setup();
  const start = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/attempts/start") {
      start(JSON.parse(String(init?.body)));
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    if (url === "/api/practice/prepare") {
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      const eligibleCount = body.filters.subtopic ? body.filters.subtopic.length * 15 : 200;
      return Response.json({ publicationToken, eligibleCount, independentSize: true, dimensions: ["subtopic"],
        availableSizes: [12, 24, 48, "all"], selectedCount: Math.min(eligibleCount, body.attemptSize === "all" ? eligibleCount : body.attemptSize) });
    }
    const params = new URL(url, "http://localhost").searchParams;
    return Response.json(params.has("cursor") ? { values: ["second-topic"], labels: ["Uso delle virgole"], publicationToken, nextCursor: null }
      : { values: ["first-topic"], labels: ["Che come soggetto"], publicationToken, nextCursor: "page2" });
  }));
  render(<SelectivePractice editionId={editionId} selective={{ category: "grammar:esempio", subtopicRevision: publicationToken }} />);
  await screen.findByText("24 domande su 200 disponibili");
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByText("Prepara il test")).toBeNull();
  await user.click(screen.getByRole("radio", { name: "Scelgo io" }));
  expect(screen.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  await user.click(await screen.findByRole("checkbox", { name: "Che come soggetto" }));
  await screen.findByText("15 domande su 15 disponibili");
  expect(screen.queryByText("first-topic")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Mostra altri sottoargomenti" }));
  await user.click(await screen.findByRole("checkbox", { name: "Uso delle virgole" }));
  await screen.findByText("24 domande su 30 disponibili");
  await user.click(screen.getByRole("button", { name: "Deseleziona tutti" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("radio", { name: /24 domande/ })).toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Uso delle virgole" }));
  await screen.findByText("15 domande su 15 disponibili");
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  await waitFor(() => expect(start).toHaveBeenCalledWith({ editionId, attemptSize: 24,
    expectedCount: 15, expectedRevision: publicationToken, filters: { subtopic: ["second-topic"] } }));
  expect(requests.every(r => r.attemptSize === 24 && r.filters.subtopic?.length !== 0)).toBe(true);
});

it("requires a label for each subtopic and strips unrelated RPC fields", async () => {
  const data = { publicationToken, values: ["subject-relative"], nextValue: null, labels: ["Che come soggetto"], extra: "private" };
  const rpc = vi.fn().mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: { ...data, labels: [] } });
  const client = { rpc } as unknown as Parameters<typeof inventory>[0];
  const query = { editionId, dimension: "subtopic", prefix: "soggetto" };
  expect(await inventory(client, query)).toEqual({ publicationToken, values: data.values, labels: data.labels, nextCursor: null });
  await expect(inventory(client, query)).rejects.toMatchObject({ status: 503 });
});

it("prepares a filter-free group in one panel and starts only the confirmed selection", async () => {
  const user = userEvent.setup();
  const start = vi.fn();
  const sizes: (number | string)[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (url === "/api/attempts/start") {
      start(body);
      return Response.json({}, { status: 503 });
    }
    expect(url).toBe("/api/practice/prepare");
    sizes.push(body.attemptSize);
    return Response.json({ publicationToken, eligibleCount: 128, independentSize: true, dimensions: [],
      availableSizes: [12, 24, 48, "all"], selectedCount: body.attemptSize === "all" ? 128 : body.attemptSize });
  }));
  render(<SelectivePractice editionId={editionId} selective={{ category: "grammar:esempio", simpleRevision: publicationToken }}
    studyLinks={<Link href="/teoria/esempio">Studia la teoria</Link>} categoryHref="/catalogo/categorie/esempio" />);
  await screen.findByText("24 domande su 128 disponibili");
  expect(sizes).toEqual([24]);
  expect(screen.queryByText("Prepara il test")).toBeNull();
  expect(screen.getAllByRole("radio")).toHaveLength(4);
  expect(screen.getByRole("radio", { name: /24 domande/ })).toBeChecked();
  expect(screen.getByRole("link", { name: "Studia la teoria" })).toHaveAttribute("href", "/teoria/esempio");
  expect(screen.getByRole("link", { name: "Torna ai gruppi" })).toHaveAttribute("href", "/catalogo/categorie/esempio");
  await user.click(screen.getByRole("radio", { name: /Tutte le domande/ }));
  await screen.findByText("Il test includerà tutte le 128 domande disponibili.");
  expect(screen.getByText("Il test potrebbe richiedere molto tempo.")).toBeVisible();
  await user.click(screen.getByRole("radio", { name: /12 domande/ }));
  await screen.findByText("12 domande su 128 disponibili");
  await user.click(screen.getByRole("button", { name: "Inizia il test" }));
  expect(start).toHaveBeenCalledExactlyOnceWith({ editionId, filters: {}, attemptSize: 12, expectedCount: 12, expectedRevision: publicationToken });
  await screen.findByRole("alert");
});
