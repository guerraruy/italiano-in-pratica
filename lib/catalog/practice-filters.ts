import "server-only";
import type { AttemptFilters, PracticeSubject, PracticeControl } from "@/lib/attempts/public-attempt";
import { exerciseFamily, PRONOUN_DIMENSIONS } from "@/lib/quiz/exercise-family";
import type { QuestionMetadata } from "@/lib/quiz/metadata";
import { categoryLabel } from "@/lib/catalog/catalog";
import type { ShuffleSettings } from "@/lib/quiz/selection";
import { selectAttemptQuestions } from "@/lib/attempts/selection";
import { practiceIt as t } from "@/lib/strings/practice-it";

/** Counts and valid configurations only; never serialize the question pool. */
export function getPracticeFilters(metadata: QuestionMetadata[], settings: ShuffleSettings = { shuffleQuestions: false, shuffleOptions: false }): { subjects: PracticeSubject[] } {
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
      controls.push({ key, label: t.filters[key], options: [{ value: "", label: t.all }, ...values.map((value) => ({ value, label: value }))] });
    }
    const categories = Object.keys(PRONOUN_DIMENSIONS).filter((category) => group.metadata.some((item) => item.category === category));
    if (group.family === "pronouns") for (const key of ["type", "form"] as const) {
      const values = [...new Set(categories.map((category) => PRONOUN_DIMENSIONS[category as keyof typeof PRONOUN_DIMENSIONS][key]))];
      const options = values.map((value) => ({ value, label: t.pronouns[value] }));
      controls.push({ key, label: t.pronouns[key], options: values.length > 1 ? [{ value: "", label: key === "type" ? "Tutti" : "Tutte" }, ...options] : options });
    }
    let combinations: Record<string, string>[] = [{}];
    if (group.family === "conjugation") {
      // Only observed pairs and their unrestricted forms can be nonempty.
      // Avoid multiplying unrelated verbs and tenses in a large sparse edition.
      combinations = [...new Set(group.metadata.flatMap(({ verb, tense }) => [
        { verb: "", tense: "" }, { verb: verb!, tense: "" }, { verb: "", tense: tense! }, { verb: verb!, tense: tense! },
      ].map((values) => JSON.stringify(values))))].map((values) => JSON.parse(values) as Record<string, string>);
    } else {
      for (const control of controls) combinations = combinations.flatMap((combination) => control.options.map(({ value }) => ({ ...combination, [control.key]: value })));
    }
    const selections: PracticeSubject["selections"] = [];
    for (const values of combinations) {
      const filters: AttemptFilters = { family: [group.family] };
      if (group.family === "conjugation") {
        if (values.verb) filters.verb = [values.verb];
        if (values.tense) filters.tense = [values.tense];
      } else if (group.family === "pronouns") {
        filters.category = categories.filter((category) => {
          const dimensions = PRONOUN_DIMENSIONS[category as keyof typeof PRONOUN_DIMENSIONS];
          return (!values.type || values.type === dimensions.type) && (!values.form || values.form === dimensions.form);
        });
      } else if (group.category) filters.category = [group.category];
      try {
        const selected = selectAttemptQuestions(questions, filters, { ...settings, shuffleQuestions: false, shuffleOptions: false }, { random: () => 0 });
        selections.push({ values, filters, count: selected.length });
      } catch { /* Missing/partial groups are not offered as valid starts. */ }
    }
    subjects.push({ id, label: group.family === "grammar" ? categoryLabel(group.category!) : t.families[group.family], controls, selections });
  }
  return { subjects };
}
