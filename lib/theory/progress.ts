export const ratings = ["review", "practice", "mastered"] as const;
export type Rating = typeof ratings[number];
export type LessonState = "studied" | Rating;
export type TheoryMarks = Record<string, LessonState>;
export type TheoryChange = { slug: string; expected: LessonState | null; state: LessonState | null };

export const theoryKey = "italiano-in-pratica:teoria:v1";

export const validTheorySlug = (slug: string) => slug.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
export const isLessonState = (value: unknown): value is LessonState =>
  value === "studied" || ratings.some(rating => rating === value);

export function validMarks(value: unknown): value is TheoryMarks {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([slug, state]) => validTheorySlug(slug) && isLessonState(state));
}

export function lessonState(marks: TheoryMarks, slug: string): LessonState | null {
  return Object.hasOwn(marks, slug) ? marks[slug] : null;
}

export function needsReview(state: LessonState | null) {
  return state === "review" || state === "practice";
}
