import { beforeEach, afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: async () => ({ client: { rpc: mocks.rpc }, user: { id: "10000000-0000-4000-8000-000000000001" } }) }));
import { scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { basicQuiz } from "../fixtures/import-schema";
const revisionId = "40000000-0000-4000-8000-000000000001";
const query = { revisionId, generation: 7 };
beforeEach(() => { vi.stubEnv("ATTEMPT_SIGNING_SECRET", "ab".repeat(32)); mocks.rpc.mockReset(); });
afterEach(() => vi.unstubAllEnvs());
it.each(["content", "cursor", "revision", "generation"])("fails closed if the two protected SQL reads disagree on %s", async field => {
 const document = basicQuiz();
 const page = { items: document.questions.map((question, i) => ({ position: i * 2, version: revisionId, question: structuredClone(question) })), after: null, generation: 7 };
 if (field === "content") document.questions[0].prompt += " diverso";
 mocks.rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "qs_preview_page" ? page : {
  document, after: field === "cursor" ? 2 : null, revisionId: field === "revision" ? "40000000-0000-4000-8000-000000000002" : revisionId,
  generation: field === "generation" ? 8 : 7,
 } }));
 await expect(scalableAdminOperation("export", query)).rejects.toMatchObject({ status: 409 });
});
