import { splitQuestionPrompt } from "./prompt-presentation";

export const PROMPT_RULE_VERSION = "1";
type Question = { id: string; type: string; prompt: string; metadata?: { category?: string; subtopic?: string; pronounVariant?: string; verb?: string; tense?: string; person?: string; polarity?: string } };
export type PromptProposal = { id: string; path: string; before: string; after: string; rule: string; status: "safe" | "review" };

/** Proposals only: never used on public reads, historical content or grading. */
export function proposePrompt(question: Question, index: number): PromptProposal | null {
  const { main, note } = splitQuestionPrompt(question.prompt);
  const prefix = ["Completa: ", "Completa la frase: ", ...(question.type === "multiple-choice" ? ["Scegli la forma corretta: "] : [])]
    .find(value => main.startsWith(value));
  const remainder = prefix ? main.slice(prefix.length) : "";
  const metadata = question.metadata;
  // Metadata-bearing conjugations and transformations require educational review.
  // Limit v1 to a capitalized, punctuated sentence with exactly one canonical blank.
  const safe = !!prefix && !metadata?.verb && !metadata?.tense && !metadata?.person && !metadata?.polarity
    && /^\p{Lu}[^\n]*[.!?]$/u.test(remainder)
    && remainder.split("___").length === 2 && !remainder.replace("___", "").includes("_")
    && !/[→⇒<>]/u.test(remainder) && !/\b(?:trasforma|riscrivi|coniuga|imperativo|congiuntivo|infinito|pronome|pronomi|scegli|scrivi|completa)\b/iu.test(remainder);
  const suspicious = /^(?:Completa\b|Scegli (?:la forma|la frase) corretta\b)/u.test(main);
  if (!safe && !suspicious) return null;
  return { id: question.id, path: `questions[${index}].prompt`, before: question.prompt,
    after: safe ? remainder + (note === null ? "" : `\nNota: ${note}`) : question.prompt,
    rule: safe ? "redundant-single-blank-prefix-v1" : "preserve-instruction-v1", status: safe ? "safe" : "review" };
}

export function promptProposals(questions: readonly Question[]): PromptProposal[] {
  return questions.flatMap((question, index) => { const proposal = proposePrompt(question, index); return proposal ? [proposal] : []; });
}

export function applyPromptProposals<T extends { questions: Question[] }>(document: T): T {
  return { ...document, questions: document.questions.map((question, index) => {
    const proposal = proposePrompt(question, index);
    return proposal?.status === "safe" ? { ...question, prompt: proposal.after } : question;
  }) };
}
