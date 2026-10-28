/** Browser-safe final corrections, returned only after completed submission. */
export type AttemptResult = {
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
