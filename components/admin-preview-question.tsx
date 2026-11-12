"use client";
import { useId, useState } from "react";
import { PromptText } from "@/components/prompt-text";
import { QuestionControls } from "@/components/question-controls";
import type { PublicQuestion } from "@/lib/quiz/public-question";

// Only the shared student-facing projection reaches this interactive renderer.
export function AdminPreviewQuestion({ question, position }: { question: PublicQuestion; position?: number }) {
  const promptId = useId();
  const [answer, setAnswer] = useState("");
  return <>
    <PromptText prompt={question.prompt} id={promptId} heading position={position} />
    <QuestionControls question={question} answer={answer} onChange={setAnswer} promptId={promptId} />
  </>;
}
