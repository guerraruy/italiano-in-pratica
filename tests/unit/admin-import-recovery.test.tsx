import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminImport } from "@/components/admin-import";
import { persistJsonImport } from "@/lib/admin/run-json-import";
import type { ImportDestination, ScalableContext } from "@/lib/admin/scalable-import-model";
import { basicQuiz } from "../fixtures/import-schema";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const groupId = "30000000-0000-4000-8000-000000000001";
const revisionId = "40000000-0000-4000-8000-000000000001";
const sample = basicQuiz();
const raw = JSON.stringify({ ...sample, questions: Array.from({ length: 50 }, (_, index) =>
  ({ ...sample.questions[index % sample.questions.length], id: `sintetica-${index}` })) });
const context: ScalableContext = {
  transportEnabled: true, revisionId, groupId, generation: 3, activeRevisionId: null, backend: "versions",
  title: "Gruppo sintetico", number: 1, settings: basicQuiz().edition.settings, quiz: basicQuiz().quiz,
  status: "draft", copyState: "complete", operationId: null, step: 0, processed: 100, total: 100, questionCount: 100,
};
function destination(count: number, generation: number): ImportDestination {
  return { id: groupId, name: "Gruppo sintetico", number: 1, category: "grammar:articoli", active: null,
    draft: { id: revisionId, count, number: 1, lastBatch: null }, native: { ...context, generation, questionCount: count } };
}
const json = (value: object, status = 200) => Response.json(value, { status });
const limited = (retry: string) => new Response("Temporaneamente sospeso", { status: 429, headers: { "Retry-After": retry } });

type Call = { operation: string; input: Record<string, unknown> };
function prepare(intercept?: (call: Call, count: number) => Response | undefined) {
  const calls: Call[] = [];
  let count = 100;
  let generation = 3;
  let certificationStep = 0;
  let receipt: { revisionId: string; inserted: number; generation: number } | undefined;
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const operation = new Headers(init.headers).get("x-admin-operation")!;
    const call = { operation, input: JSON.parse(String(init.body)) };
    calls.push(call);
    const fault = intercept?.(call, calls.filter(call => call.operation === operation).length);
    if (fault) return fault;
    switch (operation) {
      case "upload-check": return json(destination(count, generation));
      case "append-proof": return json({ token: "original", incoming: 50, warnings: [] });
      case "confirm":
        if (receipt) return json(receipt);
        if (call.input.renew) return json({ token: "renewed", incoming: 50, warnings: [] });
        count += 50;
        receipt = { revisionId, inserted: 50, generation: ++generation };
        return json(receipt);
      case "import-destination": return json(destination(count, generation));
      case "certify":
        certificationStep++;
        return json({ revisionId, generation, step: certificationStep, status: certificationStep === 1 ? "running" : "complete", errors: [] });
      default: throw new Error(`Unexpected request ${operation}`);
    }
  });
  vi.stubGlobal("fetch", fetcher);
  return { calls, count: () => count, writes: () => generation - 3 };
}

const setup = () => render(<AdminImport groups={[{ id: groupId, label: "Gruppo sintetico" }]} initialGroup={groupId} initialDestination={destination(100, 3)} />);
async function upload() {
  const file = new File([raw], "lotto-sintetico.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(raw).buffer });
  await act(async () => fireEvent.change(screen.getByLabelText("File JSON"), { target: { files: [file] } }));
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-14T09:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("respects a long Retry-After before saving, renews an expired proof and writes the batch once", async () => {
  const server = prepare(({ operation }, attempt) => {
    if (operation === "confirm" && attempt === 1) return limited("601");
    if (operation === "confirm" && attempt === 2) return json({ code: "preview-expired" }, 409);
  });
  setup();
  await upload();
  expect(screen.getByText("Importazione sospesa. Le domande non sono state ancora salvate.")).toBeVisible();
  expect(screen.getByText("Tempo rimanente: 10 min 1 s")).toBeVisible();
  expect(screen.getByLabelText("Gruppo di destinazione")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Scegli file JSON" })).toBeDisabled();
  await advance(600_000);
  expect(server.count()).toBe(100);
  expect(screen.getByText("Tempo rimanente: 0 min 1 s")).toBeVisible();
  await advance(1000);
  expect(screen.getByText(/Importazione completata: 50 domande aggiunte. Totale nella bozza: 150/)).toBeVisible();
  expect(screen.getByText(/Copertura verificata/)).toBeVisible();
  expect(server.writes()).toBe(1);
  expect(server.calls.filter(call => call.operation === "append-proof")).toHaveLength(1);
  const attempts = server.calls.filter(call => call.operation === "confirm").map(call => call.input);
  expect(attempts.map(call => call.token)).toEqual(["original", "original", "original", "renewed"]);
  expect(attempts[2].renew).toBe(true);
  for (const attempt of attempts) expect(attempt.intent).toEqual(expect.objectContaining({
    ...attempts[0].intent as object, groupId, revisionId, generation: 3, raw, operationId: expect.any(String),
  }));
  expect(new Set(attempts.map(call => (call.intent as { operationId: string }).operationId)).size).toBe(1);
  expect(JSON.stringify({ ...sessionStorage })).not.toContain(raw);
});

it.each(["import-destination", "certify"])("shows confirmed persistence and resumes only %s", async stage => {
  const server = prepare(({ operation }, attempt) => {
    if (stage === "import-destination" && operation === stage && attempt === 1)
      return limited(new Date(Date.now() + 4000).toUTCString());
    if (stage === "certify" && operation === stage && attempt === 2) return limited("4");
  });
  setup();
  await upload();
  expect(screen.getByText("50 domande salvate. Totale nella bozza: 150. Verifica della copertura in attesa.")).toBeVisible();
  expect(server.count()).toBe(150);
  expect(screen.queryByText(/non sono state ancora salvate/)).toBeNull();
  const last = server.calls.length;
  await advance(4000);
  expect(screen.getByText(/Copertura verificata/)).toBeVisible();
  expect(server.calls.slice(last).map(call => call.operation)).toEqual(stage === "certify" ? ["certify"] : ["import-destination", "certify", "certify"]);
  expect(server.writes()).toBe(1);
});

it("keeps a lost acknowledgement unknown during rate limiting and recovers the original expired receipt", async () => {
  const server = prepare(({ operation }, attempt) => { if (operation === "confirm" && attempt === 2) return limited("601"); });
  const transport = fetch;
  let lost = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const response = await transport(url, init);
    if (!lost && new Headers(init.headers).get("x-admin-operation") === "confirm") {
      lost = true;
      throw new Error("Lost confirmation after commit");
    }
    return response;
  });
  setup();
  await upload();
  expect(screen.getByText("Verifica del salvataggio in corso. Non selezionare nuovamente il file.")).toBeVisible();
  expect(screen.queryByText(/50 domande salvate|non sono state ancora salvate/)).toBeNull();
  expect(server.writes()).toBe(1);
  await advance(601_000);
  expect(screen.getByText(/Totale nella bozza: 150/)).toBeVisible();
  expect(server.writes()).toBe(1);
  const confirms = server.calls.filter(call => call.operation === "confirm");
  expect(confirms).toHaveLength(3);
  expect(confirms[0]).toEqual(confirms[2]);
});

it("stops automatic retries at the limit and offers manual resume after the last countdown", async () => {
  const server = prepare(({ operation }, attempt) => { if (operation === "confirm" && attempt <= 4) return limited("2"); });
  setup();
  await upload();
  await advance(6000);
  const resume = screen.getByRole("button", { name: "Riprendi l’importazione" });
  expect(resume).toBeDisabled();
  await advance(3000);
  expect(server.calls.filter(call => call.operation === "confirm")).toHaveLength(4);
  expect(resume).toBeEnabled();
  await act(async () => { fireEvent.click(resume); fireEvent.click(resume); });
  expect(server.calls.filter(call => call.operation === "confirm")).toHaveLength(5);
  expect(server.writes()).toBe(1);
});

it.each(["abandon", "unmount"])("cancels the scheduled retry on %s", async action => {
  const server = prepare(({ operation }) => { if (operation === "confirm") return limited("3"); });
  const view = setup();
  await upload();
  if (action === "unmount") view.unmount();
  else {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Annulla importazione" })); });
    expect(screen.getByRole("button", { name: "Scegli file JSON" })).toBeEnabled();
  }
  await advance(5000);
  expect(server.calls.filter(call => call.operation === "confirm")).toHaveLength(1);
  expect(server.writes()).toBe(0);
});

it.each(["new group", "legacy append"])("recovers a lost %s confirmation before issuing another write", async mode => {
  const isNew = mode === "new group";
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const operation = headers.get("x-admin-operation") ?? headers.get("x-import-operation")
      ?? (headers.has("x-import-preview") ? "proof" : headers.has("x-import-recover") ? "recover" : "confirm");
    calls.push(operation);
    if (operation === "upload-check") return json({ ...destination(100, 3), native: null });
    if (operation === "proof") return json({ token: "proof", recoveryToken: "receipt-lookup", incoming: 50, warnings: [] });
    if (operation === "confirm") throw new Error("Lost confirmation after commit");
    if (operation === "recover") return json({ id: revisionId });
    if (operation === "receipt") {
      expect(headers.get("x-import-recovery-token")).toBe("receipt-lookup");
      expect(init.body).toBe(raw);
      return json({ receipt: { id: revisionId, inserted: 50 } });
    }
    if (operation === "import-group") return json({ groupId });
    return json({ ...destination(isNew ? 50 : 150, 4), native: null });
  });
  const job = { raw, groupId: isNew ? "" : groupId, origin: "file" as const, operationId: crypto.randomUUID() };
  expect(await persistJsonImport(job)).toMatchObject({ inserted: 50, destination: { draft: { count: isNew ? 50 : 150 } } });
  expect(calls).toEqual(isNew ? ["proof", "confirm", "recover", "import-group", "import-destination"]
    : ["upload-check", "proof", "confirm", "receipt", "import-destination"]);
});
