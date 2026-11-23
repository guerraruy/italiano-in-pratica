import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/authorization", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/auth/authorization")>(), requireAdmin: vi.fn() }));
vi.mock("@/lib/admin/edition-lifecycle", () => ({ getEditionMetadata: vi.fn() }));
vi.mock("@/lib/admin/incremental", () => ({ getGroupWorkingSource: vi.fn() }));
vi.mock("@/lib/admin/scalable-imports", () => ({ getScalableContext: vi.fn(), scalableAdminOperation: vi.fn() }));
import { requireAdmin } from "@/lib/auth/authorization";
import { getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { getGroupWorkingSource } from "@/lib/admin/incremental";
import { getScalableContext, scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { exportConjugationCoverage } from "@/lib/admin/coverage";
import { GET } from "@/app/api/admin/editions/[id]/coverage/route";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
const id = "30000000-0000-4000-8000-000000000001", published = "40000000-0000-4000-8000-000000000001", draft = "40000000-0000-4000-8000-000000000002";
const group = { id, category: "conjugation", number: 1, quizTitle: "Coniugazioni", display_name: "Coniugazioni — Risposta scritta", active_revision_id: published, updated_at: "group-version" };
let status: "published" | "draft", revisionId: string;
const from = vi.fn();
const counts = Object.fromEntries(CONJUGATION_PERSONS.map(person => [person, 1097]));
beforeEach(() => {
  status = "published"; revisionId = published;
  vi.mocked(requireAdmin).mockResolvedValue({ client: { from } } as unknown as Awaited<ReturnType<typeof requireAdmin>>);
  vi.mocked(getEditionMetadata).mockResolvedValue(group as Awaited<ReturnType<typeof getEditionMetadata>>);
  vi.mocked(getGroupWorkingSource).mockImplementation(async () => ({ group, revisionId, draftId: status === "draft" ? draft : undefined, drafts: [] }) as unknown as Awaited<ReturnType<typeof getGroupWorkingSource>>);
  from.mockImplementation((table: string) => {
    expect(table).toBe("edition_revisions"); // No question, key, history or mutation table access.
    const chain = { select: vi.fn(() => chain), eq: vi.fn(() => chain), maybeSingle: async () => ({ data: { id: revisionId, edition_id: id, number: 7, title: group.display_name, status, updated_at: "revision-version", filters: [] } }), single: async () => ({ data: { status, updated_at: "revision-version" } }) };
    return chain;
  });
  vi.mocked(getScalableContext).mockImplementation(async () => ({ generation: 9, questionCount: 6584, backend: "versions", status, copyState: "complete" }) as Awaited<ReturnType<typeof getScalableContext>>);
  vi.mocked(scalableAdminOperation).mockImplementation(async (operation, input) => {
    expect(operation).toBe("metadata");
    const query = input as { kind: string; key?: string; cursor?: string };
    const items = query.kind === "values" ? [{ value: query.key === "verb" ? "andare" : "presente" }] : query.cursor ? [{ block: ["andare", "gerundio", null], counts: { single: 2 }, required: ["single"] }] : [{ block: ["andare", "presente", null], counts, required: [...CONJUGATION_PERSONS] }];
    return { items, generation: 9, cursor: query.kind === "coverage" && !query.cursor ? "next-page" : null };
  });
});
it("exports a published-only 6,584-question native collection through structural pages without creating a draft", async () => {
  const report = await exportConjugationCoverage(id, "published");
  expect(report).toMatchObject({ format: "italiano-in-pratica/conjugation-coverage", formatVersion: 1, group: { id, name: group.display_name }, sourceRevision: { id: published, status: "published", number: 7, updatedAt: "revision-version" }, questionCount: 6584 });
  expect(report.combinations[0]).toMatchObject({ personCounts: counts, questionCount: 6582, complete: true });
  expect(report.combinations[1]).toMatchObject({ paradigm: "impersonal-single-form", questionCount: 2, complete: false });
  expect(getGroupWorkingSource).not.toHaveBeenCalled();
  expect(scalableAdminOperation).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(report)).not.toMatch(/prompt|acceptedAnswers|explanation|audit|learner|credential/);
});
it("preserves default draft preference and supports explicitly selecting the draft", async () => {
  status = "draft"; revisionId = draft;
  for (const selection of [undefined, "draft"] as const) {
    const report = await exportConjugationCoverage(id, selection);
    expect(report.sourceRevision).toMatchObject({ id: draft, status: "draft" });
  }
});
it("explicit published selection bypasses even an ambiguous working source", async () => {
  vi.mocked(getGroupWorkingSource).mockRejectedValue(new Error("ambiguous drafts"));
  expect((await exportConjugationCoverage(id, "published")).sourceRevision.id).toBe(published);
});
it("refuses an explicitly requested absent draft without falling back", async () => {
  await expect(exportConjugationCoverage(id, "draft")).rejects.toMatchObject({ status: 409 });
});
it("rejects generation changes while reading", async () => {
  vi.mocked(getScalableContext).mockResolvedValueOnce({ generation: 8, questionCount: 6584, backend: "versions", status, copyState: "complete" } as Awaited<ReturnType<typeof getScalableContext>>);
  await expect(exportConjugationCoverage(id, "published")).rejects.toMatchObject({ status: 409 });
});
it("rejects final generation changes and mismatched totals", async () => {
  const context = { generation: 9, questionCount: 6584, backend: "versions", status, copyState: "complete" } as Awaited<ReturnType<typeof getScalableContext>>;
  vi.mocked(getScalableContext).mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context!, generation: 10 });
  await expect(exportConjugationCoverage(id, "published")).rejects.toMatchObject({ status: 409 });
  vi.mocked(getScalableContext).mockResolvedValue({ ...context!, questionCount: 6 });
  await expect(exportConjugationCoverage(id, "published")).rejects.toMatchObject({ status: 409 });
});
it("returns the existing version-1 JSON attachment for an explicit published request", async () => {
  const response = await GET(new Request(`http://localhost/api/admin/editions/${id}/coverage?source=published`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("content-disposition")).toContain("r7-pubblicata.json");
  expect(await response.json()).toMatchObject({ formatVersion: 1, sourceRevision: { id: published }, questionCount: 6584 });
});
it("rejects invalid source values before querying", async () => {
  const response = await GET(new Request(`http://localhost/api/admin/editions/${id}/coverage?source=other`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(422); expect(requireAdmin).not.toHaveBeenCalled();
});
it("retains the legacy metadata-only fallback", async () => {
  vi.mocked(getScalableContext).mockResolvedValue(null);
  const revisions = from.getMockImplementation()!;
  from.mockImplementation((table: string) => {
    if (table === "edition_revisions") return revisions(table);
    expect(table).toBe("revision_questions");
    const chain = { select: (columns: string) => { expect(columns).toBe("metadata"); return chain; }, eq: () => chain, order: () => chain,
      range: async () => ({ data: CONJUGATION_PERSONS.map(person => ({ metadata: { verb: "andare", tense: "presente", person } })) }) };
    return chain;
  });
  expect(await exportConjugationCoverage(id)).toMatchObject({ questionCount: 6, coverageComplete: true, sourceRevision: { status: "published" } });
});
it("requires live administrator authorization before any coverage read", async () => {
  const { AuthorizationError } = await import("@/lib/auth/authorization");
  vi.mocked(requireAdmin).mockRejectedValueOnce(new AuthorizationError(403));
  const response = await GET(new Request(`http://localhost/api/admin/editions/${id}/coverage?source=published`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(403); expect(from).not.toHaveBeenCalled(); expect(scalableAdminOperation).not.toHaveBeenCalled();
  expect(await response.text()).not.toMatch(/sourceRevision|personCounts/);
});
