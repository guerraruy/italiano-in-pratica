import { conjugationParadigm, conjugationPolarities, supportsConjugation } from "@/lib/quiz/conjugation-paradigm";
import { studyAnswerStatus, type StudyTable } from "./conjugations";

export type Progress = Record<string, string>;
export type Scope = { verb: string; tense: string };
export type Slot = Scope & { polarity: StudyTable["polarity"] | null; person: string | null };
export type ResponseRow = Slot & { answer: string };
export type ProgressAction = { kind: "verify"; rows: ResponseRow[] } | { kind: "clear"; scope: Scope | null };
export type ProgressSource = "guest" | "account" | "session";
export type Snapshot = { history: Progress; token: string };

export const slotKey = ({ verb, tense, polarity, person }: Slot) => JSON.stringify([verb, tense, polarity, person]);
export const storageKey = "italiano-in-pratica:coniugazioni:v1";
export const maxVerbsPerRequest = 16;

export function studyRows(groups: { verb: string; tables: StudyTable[] }[]) {
  return groups.flatMap(({ verb, tables }) => tables.flatMap(({ tense, polarity, slots }) =>
    slots.map(({ person, acceptedAnswers }) => ({ verb, tense, polarity: polarity ?? null, person, acceptedAnswers }))));
}

function decode(key: string): Slot | null {
  try {
    const parts: unknown = JSON.parse(key);
    if (!Array.isArray(parts) || parts.length !== 4 || JSON.stringify(parts) !== key) return null;
    const [verb, tense, polarity, person] = parts;
    if (![verb, tense].every(s => typeof s === "string" && s.length && s.length <= 200) ||
      !supportsConjugation(verb, tense) || !conjugationPolarities(tense).some(p => (p ?? null) === polarity)) return null;
    const people = conjugationParadigm(tense).persons;
    if (people.length ? !people.some(p => p === person) : person !== null) return null;
    return { verb, tense, polarity, person };
  } catch { return null; }
}

export function validProgress(value: unknown): value is Progress {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([key, bits]) => typeof bits === "string" && /^[01]{1,5}$/u.test(bits) && !!decode(key));
}

export function clearProgress(history: Progress, scope: Scope | null): Progress {
  if (!scope) return {};
  return Object.fromEntries(Object.entries(history).filter(([key]) => {
    const slot = decode(key);
    return slot && (slot.verb !== scope.verb || slot.tense !== scope.tense);
  }));
}

export function recordProgress(history: Progress, rows: ResponseRow[], published: ReturnType<typeof studyRows>) {
  const keys = new Map(published.map(slot => [slotKey(slot), slot.acceptedAnswers]));
  const next = { ...history };
  for (const row of rows) {
    const key = slotKey(row);
    const accepted = keys.get(key);
    if (!accepted) throw new RangeError("Invalid or repeated study slot");
    keys.delete(key);
    const status = studyAnswerStatus(row.answer, accepted);
    if (status !== "empty") next[key] = ((next[key] ?? "") + (status === "correct" ? "1" : "0")).slice(-5);
  }
  return next;
}

export const levels = ["Da rivedere", "Da allenare", "In progresso", "Buon livello", "Tutto giusto", "Pochi dati"];
export function summarize(bits: string) {
  const total = bits.length;
  const correct = bits.split("1").length - 1;
  const rate = total ? correct / total : 0;
  const level = total < 5 ? 5 : !correct ? 0 : rate <= .4 ? 1 : rate <= .6 ? 2 : rate < 1 ? 3 : 4;
  return { total, correct, rate, level };
}

type TenseResults = Map<string, (Slot & { bits: string })[]>;
export type VerbScore = ReturnType<typeof summarize> & { tenses: TenseResults };
export function verbStats(history: Progress, filter?: readonly string[]) {
  const data = new Map<string, TenseResults>();
  for (const [key, bits] of Object.entries(history)) {
    const slot = decode(key);
    if (!slot || (filter && !filter.includes(slot.tense))) continue;
    const { verb, tense } = slot;
    const tenses = data.get(verb) ?? new Map<string, (Slot & { bits: string })[]>();
    const rows = tenses.get(tense) ?? [];
    rows.push({ ...slot, bits });
    tenses.set(tense, rows);
    data.set(verb, tenses);
  }
  const scores = new Map<string, VerbScore>();
  for (const [verb, tenses] of data) {
    for (const [tense, rows] of tenses) {
      const people: readonly string[] = conjugationParadigm(tense).persons;
      rows.sort((a, b) => Number(a.polarity === "negative") - Number(b.polarity === "negative") ||
        people.indexOf(a.person ?? "") - people.indexOf(b.person ?? ""));
    }
    const bits = Array.from(tenses.values()).flat().map(row => row.bits).join("");
    scores.set(verb, { ...summarize(bits), tenses });
  }
  return scores;
}

export function rankVerbs(verbs: string[], scores: ReturnType<typeof verbStats>, descending: boolean) {
  return verbs.filter(v => scores.has(v)).sort((a, b) => {
    const x = scores.get(a)!, y = scores.get(b)!;
    return (descending ? -1 : 1) * (x.rate - y.rate) || y.total - x.total || a.localeCompare(b, "it");
  });
}
