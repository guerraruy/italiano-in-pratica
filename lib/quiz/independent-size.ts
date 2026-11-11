import { PRONOUN_CATEGORIES, type QuestionMetadata } from "./metadata";
import type { QuestionSelection } from "./selection";
import type { AttemptSize } from "./attempt-size";

export const LARGE_ATTEMPT_THRESHOLD = 100;

/** Match the engine's independent branch, never infer capability from titles. */
export function supportsIndependentSize(metadata: readonly (QuestionMetadata | undefined)[], policy?: QuestionSelection) {
  return metadata.length > 0 && metadata.every(item =>
    !(item?.verb !== undefined && item.tense !== undefined)
    && (policy === "all-questions" || !item?.category || !Object.hasOwn(PRONOUN_CATEGORIES, item.category)));
}
export function independentAttemptCount(size: AttemptSize, eligible: number) {
  return size === "all" ? eligible : Math.min(size, eligible);
}
