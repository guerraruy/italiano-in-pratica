import type { PublicQuestion } from "@/lib/quiz/public-question";
import type { QuestionMetadata } from "@/lib/quiz/metadata";
import type { ExerciseFamily } from "@/lib/quiz/exercise-family";

export type AttemptFilters = { [Key in keyof QuestionMetadata]?: NonNullable<QuestionMetadata[Key]>[] } & { family?: ExerciseFamily[] };
export type PracticeControl = { key: string; label: string; multiple?: boolean; options: { value: string; label: string }[] };
export type PracticeSubject = {
  independentSize?: boolean;
  id: string; label: string; controls: PracticeControl[];
  selections: { values: Record<string, string>; filters: AttemptFilters; count: number }[];
};
/** Public start DTO. The opaque envelope must be returned unchanged at submission. */
export type PublicAttempt = {
  attemptSize?: import("@/lib/quiz/attempt-size").AttemptSize;
  envelope: string;
  attemptId: string;
  edition: { id: string; number: number; title: string };
  revisionId: string;
  filters: AttemptFilters;
  createdAt: number;
  expiresAt: number;
  questions: PublicQuestion[];
};
