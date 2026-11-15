import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";

/** Untrusted imported content is rendered exclusively as React text. */
export function PromptText({ prompt, id, heading = false, position }: { prompt: string; id?: string; heading?: boolean; position?: number }) {
  const { main, note } = splitQuestionPrompt(prompt);
  const Main = heading ? "h3" : "p";
  return <div id={id} className="mt-5 min-w-0">
    <Main className="whitespace-pre-wrap text-xl leading-relaxed break-words">{position !== undefined && `${position}. `}{main}</Main>
    {note !== null && <>{"\n"}<PromptNote note={note} /></>}
  </div>;
}

export function PromptNote({ note, compact = false }: { note: string; compact?: boolean }) {
  return <p className={`${compact ? "mt-1 text-sm" : "mt-3 text-base"} whitespace-pre-wrap leading-relaxed break-words text-stone-600`}>Nota: {note}</p>;
}
