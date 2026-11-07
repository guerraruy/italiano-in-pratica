import type { AttemptFilters, PracticeSubject } from "@/lib/attempts/public-attempt";

export type PracticeSelection = Record<string, string | string[]>;
export function practiceDefaults(subject?: PracticeSubject | null): PracticeSelection {
  return Object.fromEntries(subject?.controls.map(({ key, options, multiple }) =>
    [key, multiple ? options.map(({ value }) => value) : options[0]?.value ?? ""]) ?? []);
}
/** Configurations partition multi-value dimensions; OR within one, AND across
 * controls. Counts are computed on the server after the pinned selection policy. */
export function practiceConfiguration(subject: PracticeSubject | null, selection: PracticeSelection) {
  if (!subject || subject.controls.some(({ key, options }) => {
    const values = Array.isArray(selection[key]) ? selection[key] : [selection[key]];
    return !values.length || new Set(values).size !== values.length || values.some((value) => !options.some((option) => option.value === value));
  })) return undefined;
  const matches = subject.selections.filter(({ values }) => subject.controls.every(({ key }) => {
    const selected = selection[key];
    return Array.isArray(selected) ? selected.includes(values[key]) : selected === values[key];
  }));
  // Require the entire Cartesian product, not merely one match per dimension.
  const partitions = subject.controls.reduce((count, { key }) =>
    count * (Array.isArray(selection[key]) ? selection[key].length : 1), 1);
  if (matches.length !== partitions) return undefined;
  if (!matches.length) return undefined;
  const filters: AttemptFilters = {};
  for (const match of matches) for (const [key, values] of Object.entries(match.filters)) {
    const dimension = key as keyof AttemptFilters;
    Object.assign(filters, { [dimension]: [...new Set([...(filters[dimension] ?? []), ...values])] });
  }
  return { filters, count: matches.reduce((sum, match) => sum + match.count, 0), ...(subject.id === "conjugation" ? { combinationSizes: matches.map(match => match.count) } : {}) };
}
