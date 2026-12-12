import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("server-only", () => ({}));
const { rpc, user } = vi.hoisted(() => ({ rpc: vi.fn(), user: { id: "10000000-0000-4000-8000-000000000001" } }));
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: async () => ({ client: { rpc }, user }), AuthorizationError: class extends Error { status = 403; } }));
vi.mock("@/lib/abuse/limits", () => ({ guardAbuse: async () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";
import { openAdminValue, scalableAdminOperation, scalableImport, scalableQuestionPage, sealAdminValue } from "@/lib/admin/scalable-imports";
import { AdminBatchImport } from "@/components/admin-batch-import";
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
import type { ScalableContext } from "@/lib/admin/scalable-import-model";
import { basicQuiz, conjugationQuiz } from "../fixtures/import-schema";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/admin/scalable/route";

const revisionId = "40000000-0000-4000-8000-000000000001", groupId = "30000000-0000-4000-8000-000000000001";
const operationId = "60000000-0000-4000-8000-000000000001";
const intent = () => ({ revisionId, groupId, generation: 3, operationId, activeRevisionId: null, origin: "paste", raw: JSON.stringify(basicQuiz()) });
const context: ScalableContext = { transportEnabled: true, revisionId, groupId, generation: 3, activeRevisionId: null, backend: "versions", title: "Gruppo sintetico", number: 1,
  settings: basicQuiz().edition.settings, quiz: basicQuiz().quiz, status: "draft", copyState: "complete", operationId, step: 2, processed: 2, total: 2, questionCount: 2 };
beforeEach(() => { rpc.mockReset(); vi.stubEnv("ATTEMPT_SIGNING_SECRET", "ac".repeat(32)); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("validates strict v1 bytes/IDs/keys and preserves all alternatives while bounding incomplete draft warnings", () => {
  const source = conjugationQuiz(); source.questions = source.questions.slice(0, 1);
  const result = validateIncrementalBatch(JSON.stringify(source));
  expect(result.success).toBe(true);
  if (result.success) { expect(result.data).toEqual(source); expect(result.warnings.length).toBeGreaterThan(0); }
  expect(validateIncrementalBatch("x".repeat(2097153))).toMatchObject({ success: false, errors: [{ path: "$" }] });
  const q = basicQuiz(); q.questions.push(q.questions[0]);
  expect(validateIncrementalBatch(JSON.stringify(q))).toMatchObject({ success: false, errors: [expect.objectContaining({ path: "questions[2].id" })] });
  expect(validateIncrementalBatch(JSON.stringify({ ...basicQuiz(), unknown: "raw" }))).toMatchObject({ success: false, errors: [expect.objectContaining({ path: "unknown" })] });
});
it("does not expand a declared Cartesian collection during incremental structural validation", () => {
  const source = conjugationQuiz();
  source.filters[0].values.push(...Array.from({ length: 200 }, (_, i) => `verbo-${i}`));
  source.filters[1].values.push(...Array.from({ length: 200 }, (_, i) => `tempo-${i}`));
  const result = validateIncrementalBatch(JSON.stringify(source));
  expect(result.success).toBe(true); expect(result.warnings.length).toBeLessThanOrEqual(100);
});
it("authenticates purpose, bytes and expiry of administrative tokens", () => {
  const token = sealAdminValue("test", { actor: user.id, value: "è l’amica" });
  expect(openAdminValue("test", token)).toEqual({ actor: user.id, value: "è l’amica" });
  expect(() => openAdminValue("other", token)).toThrow();
  expect(() => openAdminValue("test", token.slice(0, -1) + (token.endsWith("0") ? "1" : "0"))).toThrow();
  const expired = sealAdminValue("test", {}, 1);
  expect(() => openAdminValue("test", expired)).toThrow(); expect(openAdminValue("test", expired, true)).toEqual({});
});
it("binds pages to admin, exact query and generation and sends no bank or client-selected version", async () => {
  rpc.mockResolvedValue({ data: { items: [], after: 9, generation: 3 }, error: null });
  const first = await scalableQuestionPage({ revisionId, generation: 3, search: "a" });
  await scalableQuestionPage({ revisionId, generation: 3, search: "a", cursor: first.cursor });
  expect(rpc).toHaveBeenLastCalledWith("qs_preview_page", { input: { revisionId, generation: 3, search: "a", field: "id", filters: {}, after: 9 } });
  await expect(scalableQuestionPage({ revisionId, generation: 4, search: "a", cursor: first.cursor })).rejects.toMatchObject({ status: 409 });
  await expect(scalableQuestionPage({ revisionId, generation: 3, search: "b", cursor: first.cursor })).rejects.toMatchObject({ status: 409 });
});
it("previews incoming-only batches, binds confirmations and maps closed operations to Italian", async () => {
  rpc.mockImplementation(async (name: string) => name === "qs_check_batch" ? { data: { errors: [], warnings: [], after: null }, error: null }
    : name === "qs_batch_receipt" ? { data: null, error: null } : { data: null, error: { code: "55000", message: "PRIVATE_SQL" } });
  const input = intent(), preview = await scalableImport(input);
  expect(preview).toMatchObject({ success: true, incoming: 2 });
  if (!("token" in preview)) throw new Error("missing preview");
  await expect(scalableImport({ ...input, raw: input.raw + " " }, preview.token)).rejects.toMatchObject({ status: 409 });
  await expect(scalableImport(input, preview.token)).rejects.toMatchObject({ message: "Importazione scalabile non ancora attivata.", status: 409 });
  const serialized = JSON.stringify(rpc.mock.calls);
  expect(serialized).not.toMatch(/base_document|merged_document|PRIVATE_SQL/);
});
it("recovers exact committed results before checking preview expiry", async () => {
  rpc.mockResolvedValue({ data: { errors: [], warnings: [], after: null }, error: null });
  const input = intent(), preview = await scalableImport(input);
  if (!("token" in preview)) throw new Error("missing preview");
  const binding = openAdminValue("preview", preview.token);
  rpc.mockResolvedValue({ data: { revisionId, generation: 5, inserted: 2, replayed: true }, error: null });
  expect(await scalableImport(input, sealAdminValue("preview", binding, 1))).toMatchObject({ success: true, generation: 5, replayed: true });
  expect(rpc).toHaveBeenLastCalledWith("qs_batch_receipt", expect.anything());
});
it("checks later duplicate IDs even when the first page already fills the prompt-warning budget", async () => {
  const source = basicQuiz();
  source.questions = Array.from({ length: 101 }, (_, i) => ({ ...source.questions[0], id: `incoming-${i}` }));
  rpc.mockImplementation(async (_name: string, { input }: { input: { offset: number; questions: unknown[] } }) => ({
    data: input.offset === 0 ? { errors: [], warnings: Array.from({ length: 100 }, (_, i) => ({ path: `questions[${i}].prompt`, message: "Testo coincidente" })), after: null }
      : { errors: [{ path: "questions[100].id", message: "Identificatore già presente" }], warnings: [], after: null }, error: null,
  }));
  expect(await scalableImport({ ...intent(), raw: JSON.stringify(source) })).toMatchObject({ success: false, errors: [{ path: "questions[100].id" }] });
  expect(rpc.mock.calls.map(c => c[1].input.questions.length)).toEqual([100, 1]);
});
it("never accepts an unsigned item version or caller-provided score/readiness", async () => {
  await expect(scalableAdminOperation("edit", { revisionId, generation: 3, groupId, activeRevisionId: null, operationId, token: "forged", question: basicQuiz().questions[0] })).rejects.toThrow();
  await expect(scalableAdminOperation("copy", { revisionId, step: 0, ready: true })).rejects.toMatchObject({ status: 400 });
  expect(rpc).not.toHaveBeenCalled();
});
it("shows only the requested question page, retains Italian labels and hides publication controls", async () => {
  const q = basicQuiz().questions[0];
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [{ position: 0, version: operationId, token: "item", question: q }], cursor: "next", generation: 3 })));
  // Response bodies must be fresh for each independent request.
  fetcher.mockImplementation(async () => new Response(JSON.stringify({ items: [{ position: 0, version: operationId, token: "item", question: q }], cursor: "next", generation: 3 })));
  vi.stubGlobal("fetch", fetcher);
  render(<AdminPagedQuestions initial={context} />);
  await screen.findByText(`ID: ${q.id}`);
  expect(screen.queryByRole("button", { name: "Pubblica" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Pagina successiva" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ revisionId, generation: 3, cursor: "next" });
  expect(screen.getByLabelText("Cerca per identificatore")).toHaveClass("text-base", "min-h-12");
});
it("preserves operation UUID and exact raw bytes after failed confirmation, including a rate-limit response", async () => {
  const bodies: { operation: string; input: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    const operation = (init.headers as Record<string, string>)["x-admin-operation"], input = JSON.parse(init.body as string); bodies.push({ operation, input });
    if (operation === "upload-check") return new Response(JSON.stringify({ id: groupId, native: context }));
    if (operation === "append-proof") return new Response(JSON.stringify({ success: true, token: "proof", incoming: 2, warnings: [] }));
    return new Response(JSON.stringify({ errors: [{ path: "$", message: "Errore temporaneo" }] }), { status: 429 });
  }));
  render(<AdminBatchImport groupId={groupId} disabled={false} onBusy={vi.fn()} onSaved={vi.fn()} onUncertain={vi.fn()} />);
  const userEventInstance = userEvent.setup();
  const raw = intent().raw;
  const file = new File([raw], "lotto.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(raw).buffer });
  await userEventInstance.upload(screen.getByLabelText("File JSON"), file);
  expect(await screen.findByRole("alert")).toHaveTextContent("Troppe richieste");
  await userEventInstance.click(screen.getByRole("button", { name: "Riprova la stessa importazione" }));
  await waitFor(() => expect(bodies.filter(x => x.operation === "confirm")).toHaveLength(2));
  const attempts = bodies.filter(x => x.operation === "confirm");
  expect(attempts).toHaveLength(2); expect(attempts[0].input).toEqual(attempts[1].input);
  expect(sessionStorage.getItem(`iip-batch-operation:${groupId}:${revisionId}`)).toBeNull();
  expect(JSON.stringify({ ...sessionStorage })).not.toContain(intent().raw);
});
it("shows resumable copy progress without exposing an editor for a partial fork", async () => {
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockImplementation(async () => new Response(JSON.stringify({ errors: [{ message: "Riprendi più tardi." }] }), { status: 409 }));
  vi.stubGlobal("fetch", fetcher);
  render(<AdminPagedQuestions initial={{ ...context, copyState: "copying", processed: 1, total: 3, step: 2 }} />);
  expect(screen.getByText(/1 \/ 3 domande trasferite/)).toBeVisible();
  expect(screen.queryByLabelText("Incolla JSON delle nuove domande")).not.toBeInTheDocument();
  const u = userEvent.setup(); await u.click(screen.getByRole("button", { name: "Riprendi la preparazione" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Riprendi più tardi");
  await u.click(screen.getByRole("button", { name: "Riprendi la preparazione" }));
  const copies = fetcher.mock.calls.filter(([, request]) => (request.headers as Record<string, string>)["x-admin-operation"] === "copy");
  expect(copies).toHaveLength(2);
  expect(JSON.parse(String(copies[0][1].body))).toEqual(JSON.parse(String(copies[1][1].body)));
});
it("bounds and strictly decodes administrative HTTP bodies and rejects a foreign origin before RPC work", async () => {
  const make = (body: string | Uint8Array, origin = "http://localhost") => new NextRequest("http://localhost/api/admin/scalable", {
    method: "POST", headers: { origin, "content-type": "application/json", "x-admin-operation": "page" }, body: body as BodyInit,
  });
  expect((await POST(make(new Uint8Array([0xc3, 0x28])))).status).toBe(400);
  expect((await POST(make(" ".repeat(2097153)))).status).toBe(413);
  expect((await POST(make("{}", "https://foreign.invalid"))).status).toBe(403);
  const malformed = make('{"revisionId":"non-valido"}'); malformed.headers.set("x-admin-operation", "context");
  const invalid = await POST(malformed); expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ errors: [{ path: "revisionId" }] });
  expect(rpc).not.toHaveBeenCalled();
});
it("returns private/no-store bounded pages and Italian errors without SQL details", async () => {
  const make = () => new NextRequest("http://localhost/api/admin/scalable", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json", "x-admin-operation": "page" }, body: JSON.stringify({ revisionId, generation: 3 }) });
  rpc.mockResolvedValueOnce({ data: { items: [], generation: 3, after: null }, error: null });
  const response = await POST(make()); expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ items: [], generation: 3, cursor: null });
  rpc.mockResolvedValueOnce({ data: null, error: { code: "UNKNOWN", message: "PRIVATE_SQL_AND_KEYS" } });
  const failure = await POST(make()); expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain("PRIVATE_SQL_AND_KEYS");
});
it("protects unsaved item edits and retains the full answer form after a stale save", async () => {
  const q = basicQuiz().questions[0];
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => (init.headers as Record<string, string>)["x-admin-operation"] === "page"
    ? new Response(JSON.stringify({ items: [{ position: 0, version: operationId, token: "item-proof", question: q }], generation: 3, cursor: null }))
    : new Response(JSON.stringify({ errors: [{ message: "La bozza è cambiata." }] }), { status: 409 }));
  vi.stubGlobal("fetch", fetcher); vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<AdminPagedQuestions initial={context} />);
  const u = userEvent.setup();
  await u.click(await screen.findByRole("button", { name: "Modifica domanda" }));
  await u.type(screen.getByLabelText("Testo della domanda"), " Modifica conservata.");
  await u.click(screen.getByRole("button", { name: "Chiudi modifica" }));
  expect(window.confirm).toHaveBeenCalled();
  expect(screen.getByLabelText("Testo della domanda")).toHaveValue(q.prompt + " Modifica conservata.");
  await u.click(screen.getByRole("button", { name: "Salva bozza e apri anteprima" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("La bozza è cambiata.");
  expect(screen.getByLabelText("Identificatore")).toHaveValue(q.id);
  expect(screen.getByLabelText("Testo della domanda")).toHaveValue(q.prompt + " Modifica conservata.");
});
