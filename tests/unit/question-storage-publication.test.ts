import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { validateCertificationPage } from "@/lib/validation/revision-certification";
import { basicQuiz } from "../fixtures/import-schema";

it("revalidates every bounded question using the original schema without echoing protected content", () => {
 const data = basicQuiz();
 expect(validateCertificationPage({ status: "running", step: 0, phase: "questions", items: data.questions.map((document, key) => ({ key, document: { document } })) })).toEqual([]);
 const errors = validateCertificationPage({ status: "running", step: 1, phase: "questions", items: [{ key: 999, document: { document: { ...data.questions[0], correctOptionId: "protected-missing-key" } } }] });
 expect(errors).toHaveLength(1);
 expect(errors[0].path).toContain("correctOptionId");
 expect(JSON.stringify(errors)).not.toContain("protected-missing-key");
});
it("validates header settings and declarations without whole-collection reconstruction", () => {
 const data = basicQuiz();
 expect(validateCertificationPage({ status: "running", step: 0, phase: "header", items: [{ key: "header", document: { schemaVersion: 1, quiz: data.quiz, edition: data.edition, primaryCategory: "grammar:articoli" } }] })).toEqual([]);
 expect(validateCertificationPage({ status: "running", step: 0, phase: "declarations", items: [{ key: [0, 0], document: { kind: "value", data: { filter_key: "unknown", position: 0, value: "segreto", display_label: null, label_position: null } } }] })).toHaveLength(1);
 expect(() => validateCertificationPage({ status: "running", step: 0, phase: "questions", items: Array(501).fill({ key: 0, document: {} }) })).toThrow();
});

it("orchestrates exactly one protected page and refuses a forged page hash", async () => {
 const { certifyNextPage } = await import("@/lib/admin/scalable-publication");
 const target = { revisionId: "30000000-0000-4000-8000-000000000001", generation: 7, activeRevisionId: null };
 const transport = {
  begin: vi.fn().mockResolvedValue({}),
  page: vi.fn().mockResolvedValue({ status: "running", phase: "questions", step: 4, pageHash: "ab".repeat(32), items: [{ key: 77, document: { document: basicQuiz().questions[0] } }] }),
  attest: vi.fn().mockResolvedValue({ step: 5 }),
 };
 expect(await certifyNextPage(transport, target, 1)).toEqual({ step: 5 });
 expect(transport.attest).toHaveBeenCalledWith({ revisionId: target.revisionId, generation: 7, step: 4, limit: 1, pageHash: "ab".repeat(32), errors: [] });
 transport.page.mockResolvedValueOnce({ status: "running", pageHash: "forged" });
 await expect(certifyNextPage(transport, target, 1)).rejects.toMatchObject({ status: 503 });
 expect(transport.attest).toHaveBeenCalledTimes(1);
});
