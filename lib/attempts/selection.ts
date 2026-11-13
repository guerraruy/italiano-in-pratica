import "server-only";
import { supportsIndependentSize } from "@/lib/quiz/independent-size";
import { exerciseFamily } from "@/lib/quiz/exercise-family";
import { selectQuestions } from "@/lib/quiz/selection";
import type { AttemptFilters } from "./public-attempt";

/** Optional family scope is checked on the trusted pool, before unchanged sampling. */
export function selectAttemptQuestions(
  questions: Parameters<typeof selectQuestions>[0], filters: AttemptFilters,
  settings: Parameters<typeof selectQuestions>[2], options?: Parameters<typeof selectQuestions>[3],
) {
  const { family, ...metadataFilters } = filters;
  if (options?.attemptSize !== undefined && !supportsIndependentSize(questions.map(q => q.metadata), settings.questionSelection)
    && ((family && family[0] !== "conjugation") || questions.some(q => exerciseFamily(q.metadata) !== "conjugation"))) {
    throw new Error("Il numero di domande non è configurabile per questa raccolta.");
  }
  if (metadataFilters.subtopic !== undefined && questions.some(q => exerciseFamily(q.metadata) !== "grammar")) throw new Error("I sottoargomenti sono disponibili solo per gli esercizi generali.");
  if (!family) return selectQuestions(questions, metadataFilters, settings, options);
  const kind = family[0];
  const allowed = kind === "conjugation" ? ["verb", "tense", "polarity"] : kind === "grammar" ? ["category", "subtopic"] : kind === "pronouns" ? ["category"] : [];
  if (family.length !== 1 || Object.keys(metadataFilters).some((key) => !allowed.includes(key))
    || (kind === "grammar" && metadataFilters.category?.length !== 1)) throw new Error("Scegli i filtri adatti all’argomento.");
  return selectQuestions(questions.filter((question) => exerciseFamily(question.metadata) === kind), metadataFilters, settings, options);
}
