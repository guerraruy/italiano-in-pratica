import type { QuestionMetadata } from "./metadata";

type PublicQuestionBase = {
  id: string;
  prompt: string;
  metadata?: QuestionMetadata;
};

// This browser-safe model deliberately has no answer key or explanation.
export type PublicQuestion = PublicQuestionBase & (
  | { type: "multiple-choice"; options: { id: string; text: string }[] }
  | { type: "text-input" }
);
