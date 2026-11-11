import { z } from "zod";
import type { QuestionMetadata } from "./metadata";

// Same identifier contract as the installed PostgreSQL CHECK. The final
// negative lookahead avoids JavaScript $ accepting a trailing line break.
export const subtopicIdentifier = z.string().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?![\s\S])/);
export const UNSUBDIVIDED = "__unassigned";
export function subtopicValue(metadata?: QuestionMetadata) { return metadata?.subtopic ?? UNSUBDIVIDED; }
export function subtopicLabel(value: string) {
  if (value === UNSUBDIVIDED) return "Senza sottoargomento";
  const words = value.replaceAll("-", " ");
  return words.charAt(0).toLocaleUpperCase("it-IT") + words.slice(1);
}
export type SubtopicDeclaration = { key: string; labels?: { value: string; label: string }[] };
export function subtopicOptions(metadata: QuestionMetadata[], filters: SubtopicDeclaration[] = []) {
  const labels = new Map(filters.find(f => f.key === "subtopic")?.labels?.map(item => [item.value, item.label]));
  return [...new Set(metadata.map(subtopicValue))].map(value => ({ value, label: labels.get(value) ?? subtopicLabel(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, "it-IT") || a.value.localeCompare(b.value, "it-IT"));
}
export function subtopicBreakdown(metadata: QuestionMetadata[], filters: SubtopicDeclaration[] = []) {
  return subtopicOptions(metadata, filters).map(option => ({ ...option, count: metadata.filter(m => subtopicValue(m) === option.value).length }));
}
