import "server-only";
import { validateQuizJson, DEFAULT_IMPORT_LIMITS, type QuizImportV1, type ValidationIssue } from "@/lib/validation/import-schema";
import { PRONOUN_SUBJECTS } from "@/lib/quiz/metadata";
import { subtopicIdentifier, subtopicBreakdown, UNSUBDIVIDED } from "@/lib/quiz/subtopics";

export type ImportConversion = { destination: string; confirmed: boolean };
const mixedCategoryError = "Un gruppo deve contenere un solo argomento. Importa gli altri argomenti in test separati.";
const failure = (path: string, message: string) => ({ success: false as const, errors: [{ path, message }], warnings: [] as ValidationIssue[] });
export function prepareSubtopicImport(raw: string, conversion?: ImportConversion) {
  const original = validateQuizJson(raw, { mode: "draft" });
  if (!conversion) return original.success ? { ...original, report: importReport(original.data, false) } : original;
  if (!conversion.confirmed) {
    const candidate = !original.success && original.errors.length > 0 && original.errors.every(e => e.message === mixedCategoryError) ? JSON.parse(raw) as QuizImportV1 : undefined;
    const detectedCategories = !original.success && original.errors.length > 0 && original.errors.every(e => e.message === mixedCategoryError)
      ? [...new Set(candidate!.questions.map(q => q.metadata!.category!))].map(label => ({ label, count: candidate!.questions.filter(q => q.metadata!.category === label).length })) : [];
    return { ...failure("conversion.confirmed", "Conferma esplicitamente la conversione delle categorie in sottoargomenti."), detectedCategories };
  }
  if (!subtopicIdentifier.safeParse(conversion.destination).success || Object.hasOwn(PRONOUN_SUBJECTS, conversion.destination)
    || conversion.destination === "conjugation" || conversion.destination === "pronouns") {
    return failure("conversion.destination", "Scegli un identificatore valido per la categoria grammaticale di destinazione.");
  }
  // Only the original homogeneous-category error may be repaired. All other
  // original v1 errors (including unknown fields/answers/IDs/limits) stay errors.
  if (original.success || original.errors.some(e => e.message !== mixedCategoryError)
    || Buffer.byteLength(raw, "utf8") > DEFAULT_IMPORT_LIMITS.maxBytes) {
    return original.success ? failure("conversion", "La conversione richiede più categorie generiche distinte e nessun sottoargomento esistente.") : original;
  }
  const data = JSON.parse(raw) as QuizImportV1;
  if (data.questions.some(q => q.metadata?.subtopic !== undefined || q.metadata?.verb !== undefined || q.metadata?.pronounVariant !== undefined
    || !q.metadata?.category || Object.hasOwn(PRONOUN_SUBJECTS, q.metadata.category))) {
    return failure("questions", "Converti solo categorie generiche senza sottoargomenti o metadati di coniugazioni e pronomi.");
  }
  if (data.filters.some(f => f.key === "subtopic")) return failure("filters", "Il filtro dei sottoargomenti è già presente: correggi il JSON prima della conversione.");
  const categories = [...new Set([...data.questions.map(q => q.metadata!.category!), ...data.filters.filter(f => f.key === "category").flatMap(f => f.values)])];
  const ids = new Map<string, string>();
  const mapping = new Map<string, string>();
  for (const category of categories) {
    const id = category.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("it-IT").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!subtopicIdentifier.safeParse(id).success || ids.has(id)) return failure("questions.metadata.category", `Il nome «${category}» produce un identificatore ambiguo o non valido. Correggi i nomi nel JSON.`);
    ids.set(id, category); mapping.set(category, id);
  }
  const declaration = { key: "subtopic" as const, label: "Sottoargomenti", values: [...mapping.values()], labels: [...mapping].map(([label, value]) => ({ value, label })) };
  const normalized = {
    ...data,
    filters: [...data.filters.filter(f => f.key !== "category"), declaration],
    questions: data.questions.map(q => ({ ...q, metadata: { ...q.metadata, category: conversion.destination, subtopic: mapping.get(q.metadata!.category!)! } })),
  };
  const result = validateQuizJson(JSON.stringify(normalized), { mode: "draft" });
  return result.success ? { ...result, report: importReport(result.data, true) } : result;
}

export function importReport(data: QuizImportV1, converted: boolean) {
  const breakdown = data.questions.some(q => q.metadata?.subtopic !== undefined)
    ? subtopicBreakdown(data.questions.map(q => q.metadata ?? {}), data.filters) : [];
  return { category: data.questions[0].metadata?.category ?? "Coniugazioni", group: data.edition.title,
    total: data.questions.length, converted, subtopicCount: breakdown.filter(s => s.value !== UNSUBDIVIDED).length, subtopics: breakdown };
}
