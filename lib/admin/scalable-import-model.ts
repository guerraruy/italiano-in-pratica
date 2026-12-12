// Browser-safe contracts only. No validator, signing key or protected database code.
import type { ImportedQuestion, QuizImportV1 } from "@/lib/validation/import-schema";
export type ScalableContext = {
  transportEnabled?: boolean;
  revisionId: string; groupId: string; activeRevisionId: string | null; backend: "legacy" | "versions";
  generation: number | null; title: string; status: "draft" | "published"; settings: QuizImportV1["edition"]["settings"];
  number: number; quiz: QuizImportV1["quiz"]; copyState: "copying" | "complete" | null;
  step: number | null; processed: number | null; total: number | null; operationId: string | null; questionCount: number | null;
  overview?: ImportOverview;
};
export type AdminQuestionPage = { items: { position: number; version: string; question: ImportedQuestion }[]; cursor: string | null; generation: number };

export type ImportOverview = {
  groupName: string; category: string | null; visibility: "published" | "unpublished" | "archived";
  revisionNumber: number; draftCount: number | null;
  publication: { number: number; title: string; count: number } | null;
  lastBatch: { inserted: number; generation: number } | null;
  changes: { added: number; retained: number; modified: number; removed: number } | null;
  certification: "none" | "own" | "other";
  validationState: CertificationStatus["status"] | null;
};

export type CertificationStatus = {
  revisionId: string; generation: number; status: "running" | "failed" | "complete";
  phase: string; step: number; checkedCount: number; errorCount: number;
  errors: { error_number: number; field_path: string; message: string }[];
  cursor: string | null; publishedAt: string | null;
};

export type ImportDestination = {
  id: string;
  name: string;
  category: string;
  number: number;
  active: { number: number; count: number } | null;
  draft: { id: string; number: number | null; count: number | null; lastBatch: number | null } | null;
  native: ScalableContext | null;
};
