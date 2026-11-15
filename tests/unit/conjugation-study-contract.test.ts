import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createGradingClient } from "@/lib/supabase/grading";
import { GET } from "@/app/api/studio/coniugazioni/route";
import { readConjugationStudy, STUDY_EDITION_ID } from "@/lib/study/read-conjugations";
import { studyQuestions } from "@/tests/fixtures/conjugation-study";
const source = studyQuestions(["andare"], ["presente", "gerundio"]);
const revision = "40000000-0000-4000-8000-000000000001";
function harness({ stale = false, keyError = false, rows = source.questions, keys = source.questions.map(q => ({ questionId: q.question_id, type: q.type, acceptedAnswers: source.keys.get(q.question_id), explanation: "PRIVATE_EXPLANATION", correctOptionId: "PRIVATE_OPTION" })) } = {}) {
  const responses = [
    { data: { id: STUDY_EDITION_ID, active_revision_id: revision } },
    { data: { id: revision, schema_version: 1, filters: [{ key: "verb", values: ["andare"] }, { key: "tense", values: ["presente", "gerundio"] }] } },
    { data: rows }, { data: stale ? null : { id: STUDY_EDITION_ID } },
  ];
  const calls: unknown[][] = [];
  const from = vi.fn((table: string) => {
    const result = responses.shift(); const log: unknown[] = [table]; calls.push(log);
    const chain = {
      select: (value: unknown) => { log.push(["select", value]); return chain; },
      eq: (key: string, value: unknown) => { log.push(["eq", key, value]); return chain; },
      in: (key: string, value: unknown) => { log.push(["in", key, value]); return chain; },
      order: (value: unknown) => { log.push(["order", value]); return chain; },
      range: (a: number, b: number) => { log.push(["range", a, b]); return chain; },
      maybeSingle: () => Promise.resolve(result),
      then: (resolve: (value: unknown) => void) => Promise.resolve(result).then(resolve),
    };
    return chain;
  });
  const rpc = vi.fn().mockResolvedValue({ data: keys, error: keyError ? { message: "PRIVATE_PROVIDER_ERROR" } : null });
  return { client: { from, rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202" } }) } as unknown as Awaited<ReturnType<typeof createClient>>, calls, from, rpc,
    factory: vi.fn(() => ({ rpc })) as unknown as typeof createGradingClient };
}

describe("narrow public study read contract", () => {
  it("fetches only current-group selected-verb/tense metadata and exact keys, projecting away every protected field", async () => {
    const rows = source.questions.filter(q => q.metadata.tense === "presente");
    const h = harness({ rows, keys: rows.map(q => ({ questionId: q.question_id, type: q.type, acceptedAnswers: source.keys.get(q.question_id), explanation: "PRIVATE_EXPLANATION", correctOptionId: "PRIVATE_OPTION" })) });
    const data = await readConjugationStudy(h.client, { verb: "andare", tenses: ["presente"] }, h.factory);
    expect(data.tables[0].slots).toHaveLength(6);
    expect(JSON.stringify(data)).not.toMatch(/PRIVATE|questionId|question_id|revision|prompt|explanation|correctOption|position|edition|history|user/i);
    expect(h.calls[0]).toContainEqual(["eq", "id", STUDY_EDITION_ID]);
    expect(h.calls[0]).toContainEqual(["eq", "visibility", "published"]);
    expect(h.calls[0]).toContainEqual(["eq", "quizzes.primary_category", "conjugation"]);
    expect(h.calls[1]).toContainEqual(["eq", "id", revision]);
    expect(h.calls[2]).toContainEqual(["select", "question_id,type,metadata"]);
    expect(h.calls[2]).toContainEqual(["eq", "metadata->>verb", "andare"]);
    expect(h.calls[2]).toContainEqual(["in", "metadata->>tense", ["presente"]]);
    expect(h.calls[3]).toContainEqual(["eq", "active_revision_id", revision]);
    expect(h.rpc).toHaveBeenCalledExactlyOnceWith("get_attempt_grading_items", { pinned_edition: STUDY_EDITION_ID, pinned_revision: revision, selected_questions: rows.map(q => q.question_id) });
  });
  it("availability queries contain no keys and keep impersonal forms", async () => {
    const h = harness(); const data = await readConjugationStudy(h.client, { verb: "andare" }, h.factory);
    expect(data.tenses).toEqual(["presente", "gerundio"]); expect(data.tables).toEqual([]); expect(h.factory).not.toHaveBeenCalled();
  });
  it.each([{ editionId: "forged" }, { revisionId: revision }, { questionIds: ["forged"] }, { verb: "andare", tenses: ["presente", "presente"] }, { tenses: ["presente"] }, { verb: "" }, { verb: "a".repeat(201) }])("rejects untrusted content selectors or malformed input before any DB read: %j", async input => {
    const h = harness(); await expect(readConjugationStudy(h.client, input, h.factory)).rejects.toMatchObject({ status: 400 }); expect(h.from).not.toHaveBeenCalled(); expect(h.factory).not.toHaveBeenCalled();
  });
  it.each([{ verb: "estraneo" }, { verb: "andare", tenses: ["bozza"] }])("rejects values outside the current published declaration: %j", async input => {
    const h = harness(); await expect(readConjugationStudy(h.client, input, h.factory)).rejects.toMatchObject({ status: 400 }); expect(h.rpc).not.toHaveBeenCalled();
  });
  it("rejects incomplete tenses before reading any keys", async () => {
    const h = harness({ rows: source.questions.slice(0, 5) });
    await expect(readConjugationStudy(h.client, { verb: "andare", tenses: ["presente"] }, h.factory)).rejects.toMatchObject({ status: 400 }); expect(h.rpc).not.toHaveBeenCalled();
  });
  it("discards the whole response if the publication changes while reading", async () => {
    const h = harness({ stale: true });
    await expect(readConjugationStudy(h.client, { verb: "andare", tenses: ["presente", "gerundio"] }, h.factory)).rejects.toMatchObject({ status: 409 });
  });
  it.each(["missing", "reordered", "wrong-type", "empty"])("fails closed on inconsistent key projections: %s", async mode => {
    const keys = source.questions.map(q => ({ questionId: q.question_id, type: q.type, acceptedAnswers: source.keys.get(q.question_id), explanation: "PRIVATE_EXPLANATION", correctOptionId: "PRIVATE_OPTION" }));
    if (mode === "missing") keys.pop();
    if (mode === "reordered") keys.reverse();
    if (mode === "wrong-type") keys[0] = { ...keys[0], questionId: "unrelated" };
    if (mode === "empty") keys[0].acceptedAnswers = ["   "];
    const h = harness({ keys });
    await expect(readConjugationStudy(h.client, { verb: "andare", tenses: ["presente", "gerundio"] }, h.factory)).rejects.toMatchObject({ status: 503 });
  });
  it("hides service failures and never returns an internal provider error", async () => {
    const h = harness({ keyError: true });
    await expect(readConjugationStudy(h.client, { verb: "andare", tenses: ["presente", "gerundio"] }, h.factory)).rejects.toThrow("Le coniugazioni non sono disponibili");
  });
});

describe("study HTTP contract", () => {
  it.each(["editionId=x", "revisionId=x", "questionId=x", "verb=andare&verb=essere", "include=answers", `verb=${"x".repeat(8200)}`])("rejects unsupported selectors before client initialization: %s", async query => {
    const response = await GET(new NextRequest(`http://localhost/api/studio/coniugazioni?${query}`));
    expect(response.status).toBe(400); expect(response.headers.get("cache-control")).toContain("no-store"); expect(createClient).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ error: "Seleziona un verbo e tempi disponibili." });
  });
  it("sanitizes unexpected failures", async () => {
    vi.mocked(createClient).mockRejectedValueOnce(new Error("PRIVATE_CONFIGURATION"));
    const response = await GET(new NextRequest("http://localhost/api/studio/coniugazioni"));
    expect(response.status).toBe(503); expect(JSON.stringify(await response.json())).not.toMatch(/PRIVATE/);
  });
});
