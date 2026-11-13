import "server-only";
import { supportsIndependentSize } from "@/lib/quiz/independent-size";
import { subtopicOptions } from "@/lib/quiz/subtopics";
import type { AttemptFilters, PracticeSubject, PracticeControl } from "@/lib/attempts/public-attempt";
import { exerciseFamily } from "@/lib/quiz/exercise-family";
import { PRONOUN_SUBJECTS, type QuestionMetadata } from "@/lib/quiz/metadata";
import { categoryLabel } from "@/lib/catalog/catalog";
import type { ShuffleSettings } from "@/lib/quiz/selection";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Counts and valid configurations only; never serialize the question pool. */
export function getPracticeFilters(metadata: QuestionMetadata[], settings: ShuffleSettings = { shuffleQuestions: false, shuffleOptions: false }, filters: Parameters<typeof subtopicOptions>[1] = []): { subjects: PracticeSubject[] } {
  const questions = metadata.map((item, index) => ({ id: String(index), type: "text-input" as const, prompt: "", metadata: item }));
  const subjects: PracticeSubject[] = [];
  const groups = new Map<string, { family: ReturnType<typeof exerciseFamily>; category?: string; metadata: QuestionMetadata[] }>();
  for (const item of metadata) {
    const family = exerciseFamily(item);
    const id = family === "grammar" ? `grammar:${item.category}` : family;
    if (!groups.has(id)) groups.set(id, { family, ...(family === "grammar" ? { category: item.category } : {}), metadata: [] });
    groups.get(id)!.metadata.push(item);
  }
  for (const [id, group] of groups) {
    const controls: PracticeControl[] = [];
    if (group.family === "conjugation") for (const key of ["verb", "tense"] as const) {
      const values = [...new Set(group.metadata.map((item) => item[key]!))];
      controls.push({ key, label: t.filters[key], multiple: true, options: values.map((value) => ({ value, label: value })) });
    }
    const hasImperative = group.family === "conjugation" && group.metadata.some(m => m.tense === "imperativo");
    if (hasImperative) controls.push({ key: "polarity", label: "Forma dell’imperativo", options: [
      { value: "both", label: "Entrambi" }, { value: "affirmative", label: "Affermativo" }, { value: "negative", label: "Negativo" },
    ] });
    const categories = Object.keys(PRONOUN_SUBJECTS).filter((category) => group.metadata.some((item) => item.category === category));
    if (group.family === "pronouns") controls.push({ key: "category", label: t.pronounTypes, multiple: true,
      options: categories.map((value) => ({ value, label: categoryLabel(value) })) });
    if (group.family === "grammar" && group.metadata.some(item => item.subtopic !== undefined)) controls.push({
      key: "subtopic", label: "Sottoargomenti", multiple: true, options: subtopicOptions(group.metadata, filters),
    });
    let combinations: Record<string, string>[] = [{}];
    if (group.family === "conjugation") {
      // Disjoint complete pairs: the browser adds counts, never candidate questions.
      combinations = [...new Set(group.metadata.map(({ verb, tense }) =>
        JSON.stringify({ verb, tense })))].map((values) => JSON.parse(values) as Record<string, string>);
    } else {
      for (const control of controls) combinations = combinations.flatMap((combination) => control.options.map(({ value }) => ({ ...combination, [control.key]: value })));
    }
    if (hasImperative) combinations = combinations.flatMap(c => ["both", "affirmative", "negative"].map(polarity => ({ ...c, polarity })));
    const selections: PracticeSubject["selections"] = [];
    for (const values of combinations) {
      const filters: AttemptFilters = { family: [group.family] };
      if (group.family === "conjugation") {
        if (values.verb) filters.verb = [values.verb];
        if (values.tense) filters.tense = [values.tense];
        if (values.polarity && values.polarity !== "both") filters.polarity = [values.polarity as "affirmative" | "negative"];
      } else if (group.family === "pronouns") {
        filters.category = [values.category];
      } else if (group.category) filters.category = [group.category];
      if (values.subtopic !== undefined) filters.subtopic = [values.subtopic];
      try {
        const selected = selectAttemptQuestions(questions, filters, { ...settings, shuffleQuestions: false, shuffleOptions: false }, { random: () => 0 });
        selections.push({ values, filters, count: selected.length });
      } catch { /* Missing/partial groups are not offered as valid starts. */ }
    }
    subjects.push({ independentSize: supportsIndependentSize(group.metadata, settings.questionSelection), id, label: group.family === "grammar" ? categoryLabel(group.category!) : t.families[group.family], controls, selections });
  }
  return { subjects };
}
