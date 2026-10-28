import type { PublicQuestion } from "@/lib/quiz/public-question";
import type { FILTER_KEYS } from "@/lib/quiz/metadata";

export type PracticeFilter = { key: (typeof FILTER_KEYS)[number]; label: string; values: string[] };
/** Public start DTO. The opaque envelope must be returned unchanged at submission. */
export type PublicAttempt = {
  envelope: string;
  attemptId: string;
  edition: { id: string; number: number; title: string };
  revisionId: string;
  filters: Partial<Record<PracticeFilter["key"], string[]>>;
  createdAt: number;
  expiresAt: number;
  questions: PublicQuestion[];
};
