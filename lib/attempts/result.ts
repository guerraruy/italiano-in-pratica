/** Browser-safe final corrections, returned only after completed submission. */
export type AttemptPersistence = "saved" | "not-saved" | "ineligible" | "failed" | "conflict";
export type AttemptResult = {
  persistence?: AttemptPersistence;
  total: number;
  attempted: number;
  correct: number;
  percentage: number;
  items: Array<{
    questionId: string;
    type: "multiple-choice" | "text-input";
    answer: string;
    correctAnswers: string[];
    correct: boolean;
    explanation?: string;
  }>;
};
