import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { mergeIncremental } from "@/lib/admin/incremental-merge";
import { basicQuiz, conjugationQuiz, pronounQuiz, expandedPool } from "@/tests/fixtures/import-schema";
import { AdminIncremental } from "@/components/admin-incremental";
import { incrementalIt as t } from "@/lib/strings/incremental-it";
const raw = JSON.stringify;
function additions(quiz = basicQuiz()) { const q = structuredClone(quiz); q.questions.forEach(item => { item.id += "-new"; }); return q; }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("incremental append proposal", () => {
  it("preserves exact questions/answers/order/identity/settings and counts", () => {
    const base = basicQuiz(); const incoming = additions(); incoming.quiz.title = "Titolo ignorato"; incoming.edition.title = "Ignorato"; incoming.edition.number = 99;
    incoming.edition.settings.shuffleOptions = false;
    const before = structuredClone(base); const result = mergeIncremental(base, raw(incoming));
    expect(result.success).toBe(true); if (!result.success) return;
    expect(result.data.questions).toEqual([...base.questions, ...incoming.questions]);
    expect(result.data.quiz).toEqual(base.quiz); expect(result.data.edition).toEqual(base.edition); expect(base).toEqual(before);
    expect(result.summary).toEqual({ existing: 2, incoming: 2, total: 4, verbs: [], tenses: [] });
    expect(result.similarities).toHaveLength(2); expect(result.publishable).toBe(true);
  });
  it("rejects existing and repeated incoming IDs with readable IDs, no partial proposal", () => {
    const base = basicQuiz(); expect(mergeIncremental(base, raw(base))).toMatchObject({ success: false, stage: "merge", errors: [expect.objectContaining({ message: expect.stringContaining(base.questions[0].id) }), expect.anything()] });
    const incoming = additions(); incoming.questions.push(incoming.questions[0]);
    expect(mergeIncremental(base, raw(incoming))).toMatchObject({ success: false, stage: "structure", errors: [expect.objectContaining({ message: expect.stringContaining(incoming.questions[0].id) })] });
  });
  it("unions new verbs/tenses; incomplete rectangular expansion stays draft-only", () => {
    const base = conjugationQuiz(["andare", "essere"]); const incoming = additions(conjugationQuiz(["avere"]));
    const complete = mergeIncremental(base, raw(incoming)); expect(complete.success).toBe(true);
    if (!complete.success) return;
    expect(complete.summary).toMatchObject({ existing: 12, incoming: 6, total: 18, verbs: ["avere"] }); expect(complete.publishable).toBe(true);
    const tense = additions(conjugationQuiz()); tense.filters[1].values = ["imperfetto"]; tense.questions.forEach(q => { q.metadata!.tense = "imperfetto"; });
    const incomplete = mergeIncremental(base, raw(tense)); expect(incomplete.success).toBe(true);
    if (!incomplete.success) return;
    expect(incomplete.publishable).toBe(false); expect(incomplete.warnings).toHaveLength(6);
    expect(incomplete.warnings[0].message).toContain("essere / imperfetto"); expect(incomplete.summary.tenses).toEqual(["imperfetto"]);
    tense.questions = tense.questions.slice(0, 1); expect(mergeIncremental(base, raw(tense))).toMatchObject({ success: true, publishable: false });
  });
  it("uses metadata values when incoming filters are omitted, rejects missing metadata/incompatible labels/dimensions/category", () => {
    const base = conjugationQuiz(); const incoming = additions(conjugationQuiz(["essere"])); incoming.filters = [];
    const result = mergeIncremental(base, raw(incoming)); expect(result.success).toBe(true);
    if (result.success) expect(result.data.filters[0].values).toEqual(["andare", "essere"]);
    incoming.filters = [{ key: "verb", label: "Etichetta diversa", values: ["essere"] }]; expect(mergeIncremental(base, raw(incoming)).success).toBe(false);
    expect(mergeIncremental(base, raw(additions(pronounQuiz()))).success).toBe(false);
    const generic = basicQuiz(); generic.filters = [{ key: "verb", label: "Verbo", values: ["andare"] }]; expect(mergeIncremental(base, raw(generic)).success).toBe(false);
    const extra = additions(basicQuiz()); extra.filters = [{ key: "category", label: "Categoria", values: ["articoli"] }];
    expect(mergeIncremental(basicQuiz(), raw(extra))).toMatchObject({ success: true });
  });
  it.each([undefined, "one-per-slot", "all-questions"] as const)("preserves pronoun policy %s and unequal counts, including 32/96 pools", policy => {
    const base = expandedPool(pronounQuiz(), 3); if (policy) base.edition.settings.questionSelection = policy;
    const incoming = additions(pronounQuiz()); incoming.questions = incoming.questions.slice(0, 2);
    const result = mergeIncremental(base, raw(incoming)); expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.edition.settings).toEqual(base.edition.settings); expect(result.summary.total).toBe(98); expect(result.publishable).toBe(true);
  });
  it("retains byte/question limits and strict v1 validation", () => {
    expect(mergeIncremental(basicQuiz(), " ".repeat(2097153)).success).toBe(false);
    const incoming = additions(); incoming.questions = Array.from({ length: 5001 }, (_,i) => ({ ...incoming.questions[0], id: `new-${i}` }));
    expect(mergeIncremental(basicQuiz(), raw(incoming)).success).toBe(false);
    expect(mergeIncremental(basicQuiz(), '{"schemaVersion":2}')).toMatchObject({ success: false, stage: "structure" });
  });
});
it("Italian preview requires explicit confirmation, invalidates on edits, announces server failures and success", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, token: "a".repeat(64), title: "Gruppo sintetico", draftId: "draft", targetNumber: 1,
    summary: { existing: 6, incoming: 12, total: 18, verbs: ["essere", "avere"], tenses: [] }, warnings: [], similarities: [], publishable: true, additions: [] }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ errors: [{ path: "$", message: t.conflict }] }) });
  vi.stubGlobal("fetch", fetcher); render(<AdminIncremental id="group" />);
  expect(screen.getByRole("button", { name: t.file })).toBeInTheDocument(); expect(screen.getByText(t.noFile)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(t.paste), { target: { value: "{}" } }); fireEvent.click(screen.getByRole("button", { name: t.preview }));
  expect(await screen.findByText("Gruppo: Gruppo sintetico")).toBeInTheDocument(); expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByText("18")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: t.confirm }));
  expect(await screen.findByRole("alert")).toHaveTextContent(t.conflict); await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
  expect(screen.queryByText(t.saved)).not.toBeInTheDocument();
});

it("retains the previous payload and blocks preview while reading; stale file completion cannot overwrite pasted JSON", async () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  render(<AdminIncremental id="group" />);
  const textarea = screen.getByLabelText(t.paste), input = screen.getByLabelText(t.file);
  fireEvent.change(textarea, { target: { value: "previous JSON" } });
  let finish!: (buffer: ArrayBuffer) => void;
  const file = new File(["new"], "aggiunte.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", { value: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }) });
  fireEvent.change(input, { target: { files: [file] } });
  expect(textarea).toHaveValue("previous JSON"); expect(screen.getByRole("status")).toHaveTextContent(t.reading);
  const button = screen.getByRole("button", { name: t.preview }); expect(button).toBeDisabled();
  fireEvent.click(button); expect(fetcher).not.toHaveBeenCalled();
  // A later local edit invalidates an earlier read, including programmatic input.
  fireEvent.change(textarea, { target: { value: "latest pasted JSON" } });
  await act(async () => { finish(new TextEncoder().encode("stale file JSON").buffer as ArrayBuffer); });
  expect(textarea).toHaveValue("latest pasted JSON"); expect(button).toBeEnabled();
  expect(screen.queryByText(t.reading)).not.toBeInTheDocument();
});
it("shows saved success only after server confirmation and offers return navigation without implying cancellation", async () => {
  let finish!: (value: unknown) => void;
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, token: "a".repeat(64), title: "Gruppo", draftId: "draft", targetNumber: 1,
    summary: { existing: 2, incoming: 2, total: 4, verbs: [], tenses: [] }, warnings: [], similarities: [], publishable: true, additions: [] }) })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", fetcher); render(<AdminIncremental id="group" />);
  fireEvent.change(screen.getByLabelText(t.paste), { target: { value: "{}" } });
  fireEvent.click(screen.getByRole("button", { name: t.preview })); await screen.findByText("Gruppo: Gruppo");
  const confirm = screen.getByRole("button", { name: t.confirm }); fireEvent.click(confirm); fireEvent.click(confirm);
  expect(fetcher).toHaveBeenCalledTimes(2); expect(screen.queryByText(t.saved)).not.toBeInTheDocument();
  const id = "40000000-0000-4000-8000-000000000009";
  await act(async () => { finish({ ok: true, json: async () => ({ success: true, id, inserted: 2, total: 4 }) }); });
  expect(await screen.findByText("2 domande aggiunte alla bozza; totale 4.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Esamina la bozza" })).toHaveAttribute("href", `/admin/bozze/${id}`);
  expect(screen.getByRole("link", { name: t.back })).toHaveAttribute("href", "/admin/versioni/group/gestione");
  expect(screen.queryByRole("link", { name: t.cancel })).not.toBeInTheDocument();
});
