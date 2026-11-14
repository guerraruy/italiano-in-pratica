import { splitQuestionPrompt } from "./prompt-presentation";

export const PROMPT_RULE_VERSION = "2";
type Question = { id: string; type: string; prompt: string; metadata?: { category?: string; subtopic?: string; pronounVariant?: string; verb?: string; tense?: string; person?: string; polarity?: string } };
export type PromptProposal = { id: string; path: string; before: string; after: string; rule: string; status: "safe" | "review" };

// Owner-reviewed sentence contexts, not a blanket exception for the word scegli.
const reviewedChoiceContexts = [
  ["io", "Sono io quello disponibile, non tu"],
  ["tu", "Sei tu quello disponibile, non io"],
  ["noi", "Siamo noi quelli disponibili, non voi"],
  ["voi", "Siete voi quelli disponibili, non noi"],
] as const;

/** Proposals only: never used on public reads, historical content or grading. */
export function proposePrompt(question: Question, index: number): PromptProposal | null {
  const { main, note } = splitQuestionPrompt(question.prompt);
  const prefix = ["Completa: ", "Completa la frase: ", ...(question.type === "multiple-choice" ? ["Scegli la forma corretta: "] : [])]
    .find(value => main.startsWith(value));
  const remainder = prefix ? main.slice(prefix.length) : "";
  const metadata = question.metadata;
  const reviewedChoice = prefix === "Completa la frase: " && question.type === "text-input"
    && metadata?.category === "direct-stressed" && reviewedChoiceContexts.some(([variant, context]) =>
      metadata.pronounVariant === variant && remainder === `${context}: scegli ___!`);
  // Mask the reviewed embedded verb only for instruction detection. The proposed
  // prompt always retains the entire remainder verbatim, including scegli.
  const instructionText = reviewedChoice ? remainder.replace(/: scegli ___!$/u, ": ___!") : remainder;
  // Metadata-bearing conjugations and transformations require educational review.
  // Require a capitalized, punctuated sentence with exactly one canonical blank.
  const safe = !!prefix && !metadata?.verb && !metadata?.tense && !metadata?.person && !metadata?.polarity
    && /^\p{Lu}[^\n]*[.!?]$/u.test(remainder)
    && remainder.split("___").length === 2 && !remainder.replace("___", "").includes("_")
    && !/[→⇒<>]/u.test(remainder) && !/\b(?:trasforma|riscrivi|coniuga|imperativo|congiuntivo|infinito|pronome|pronomi|scegli|scrivi|completa)\b/iu.test(instructionText);
  const suspicious = /^(?:Completa\b|Scegli (?:la forma|la frase) corretta\b)/u.test(main);
  if (!safe && !suspicious) return null;
  return { id: question.id, path: `questions[${index}].prompt`, before: question.prompt,
    after: safe ? remainder + (note === null ? "" : `\nNota: ${note}`) : question.prompt,
    rule: safe ? (reviewedChoice ? "reviewed-pronoun-choice-prefix-v2" : "redundant-single-blank-prefix-v1") : "preserve-instruction-v1", status: safe ? "safe" : "review" };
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
