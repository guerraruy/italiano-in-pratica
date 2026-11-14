"use client";
import { useId, useState } from "react";
import { QuestionPrompt } from "@/components/question-prompt";
import { QuestionControls } from "@/components/question-controls";
import type { PublicQuestion } from "@/lib/quiz/public-question";

// Only the shared student-facing projection reaches this interactive renderer.
export function AdminPreviewQuestion({ question, position }: { question: PublicQuestion; position?: number }) {
  const promptId = useId();
  const [answer, setAnswer] = useState("");
  return <>
    <QuestionPrompt question={question} promptId={promptId} heading position={position} />
    <QuestionControls question={question} answer={answer} onChange={setAnswer} promptId={promptId} />
  </>;
}
