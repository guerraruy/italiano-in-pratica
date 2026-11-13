import "server-only";
import { compareConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { validateQuizJson, validateRevisionJson, type QuizImportV1, type ValidationIssue } from "@/lib/validation/import-schema";
import { incrementalIt as t } from "@/lib/strings/incremental-it";

/** Pure append proposal; both input and merged documents use the trusted v1 validator. */
export function mergeIncremental(base: QuizImportV1, raw: string) {
  const input = validateQuizJson(raw, { mode: "draft" });
  if (!input.success) return { ...input, stage: "structure" as const };
  const errors: ValidationIssue[] = [];
  const ids = new Set(base.questions.map(q => q.id));
  const category = primaryCategory(base.questions[0]?.metadata);
  input.data.questions.forEach((q, i) => {
    if (ids.has(q.id)) errors.push({ path: `questions[${i}].id`, message: `Identificatore già presente nel gruppo: «${q.id}». Nessuna domanda sostituita.` });
    if (primaryCategory(q.metadata) !== category) errors.push({ path: `questions[${i}].metadata`, message: t.category });
  });
  // Existing order/labels win. New dimensions must apply to every old and new item.
  const filters = structuredClone(base.filters);
  for (const filter of input.data.filters) {
    const existing = filters.find(f => f.key === filter.key);
    if (existing) {
      if (existing.label !== filter.label) errors.push({ path: `filters[${input.data.filters.indexOf(filter)}].label`, message: t.filters });
      existing.values = [...new Set([...existing.values, ...filter.values])];
      for (const item of filter.labels ?? []) {
        const previous = existing.labels?.find(label => label.value === item.value);
        if (previous && previous.label !== item.label) errors.push({ path: `filters[${input.data.filters.indexOf(filter)}].labels`, message: "Etichette dei sottoargomenti in conflitto." });
        else if (!previous) { existing.labels ??= []; existing.labels.push(structuredClone(item)); }
      }
    } else filters.push(structuredClone(filter));
  }
  const questions = [...base.questions, ...input.data.questions];
  // Metadata may introduce values even if the incoming payload omits a filter.
  for (const filter of filters) for (const q of questions) {
    const value = q.metadata?.[filter.key];
    if (value !== undefined && !filter.values.includes(value)) filter.values.push(value);
  }
  if (errors.length) return { success: false as const, stage: "merge" as const, errors, warnings: [] };
  const merged = validateRevisionJson(JSON.stringify({ ...base, filters, questions }), { mode: "draft" });
  if (!merged.success) return { ...merged, stage: "merge" as const };
  const publication = validateRevisionJson(JSON.stringify(merged.data), { mode: "publish" });
  const prompts = new Set(base.questions.map(q => q.prompt.trim().toLocaleLowerCase("it-IT")));
  const similarities = input.data.questions.filter(q => prompts.has(q.prompt.trim().toLocaleLowerCase("it-IT")))
    .map(q => ({ path: `questions.${q.id}`, message: `Il testo di «${q.id}» coincide con una domanda esistente. Verifica la possibile duplicazione; entrambe saranno conservate.` }));
  const values = (key: "verb" | "tense") => [...new Set(input.data.questions.map(q => q.metadata?.[key]).filter((v): v is string => !!v))]
    .filter(v => !base.questions.some(q => q.metadata?.[key] === v) && !base.filters.some(f => f.key === key && f.values.includes(v)));
  return { success: true as const, data: merged.data, additions: input.data.questions,
    coverage: category === "conjugation" ? compareConjugationCoverage(base, merged.data) : null,
    warnings: merged.warnings, similarities, publishable: publication.success,
    summary: { existing: base.questions.length, incoming: input.data.questions.length, total: questions.length, verbs: values("verb"), tenses: values("tense") } };
}
