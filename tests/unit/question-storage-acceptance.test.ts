import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { collectionPart, percentiles } from "../fixtures/question-storage-acceptance";
import { validateQuizJson } from "@/lib/validation/import-schema";

it("generates complete distinct 64-slot synthetic verbs and uses nearest-rank percentiles", () => {
  const part = collectionPart(0, 2);
  expect(part.questions).toHaveLength(128);
  expect(new Set(part.questions.map(q => q.id)).size).toBe(128);
  expect(validateQuizJson(JSON.stringify(part), { mode: "publish" }).success).toBe(true);
  expect(percentiles(Array.from({ length: 20 }, (_, i) => 20 - i))).toEqual({ n: 20, p50: 10, p95: 19, max: 20 });
});
