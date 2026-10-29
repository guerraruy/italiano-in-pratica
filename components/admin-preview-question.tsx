"use client";
import { useState } from "react";
import { QuestionControls } from "@/components/question-controls";
import type { PublicQuestion } from "@/lib/quiz/public-question";

// Only the shared student-facing projection reaches this interactive renderer.
export function AdminPreviewQuestion({ question }: { question: PublicQuestion }) {
  const [answer, setAnswer] = useState("");
  return <QuestionControls question={question} answer={answer} onChange={setAnswer} />;
}
