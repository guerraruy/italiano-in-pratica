// Browser-safe contracts only. No validator, signing key or protected database code.
import type { ImportedQuestion, QuizImportV1 } from "@/lib/validation/import-schema";
export type ScalableContext = {
  transportEnabled?: boolean;
  revisionId: string; groupId: string; activeRevisionId: string | null; backend: "legacy" | "versions";
  generation: number | null; title: string; status: "draft" | "published"; settings: QuizImportV1["edition"]["settings"];
  number: number; quiz: QuizImportV1["quiz"]; copyState: "copying" | "complete" | null;
  step: number | null; processed: number | null; total: number | null; operationId: string | null; questionCount: number | null;
};
export type AdminQuestionPage = { items: { position: number; version: string; question: ImportedQuestion }[]; cursor: string | null; generation: number };
