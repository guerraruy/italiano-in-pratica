import { conjugationParadigm, conjugationPolarities } from "@/lib/quiz/conjugation-paradigm";
import { normalizeAnswer } from "@/lib/quiz/normalization";

export type StudySlot = { person: string | null; acceptedAnswers: string[] };
export type StudyTable = { tense: string; polarity?: "affirmative" | "negative"; slots: StudySlot[] };
export type StudyData = { nextCursor?: string | null; verbs: string[]; verb: string | null; tenses: string[]; tables: StudyTable[] };
export type StudyQuestion = { question_id: string; type: "text-input"; metadata: {
  verb: string; tense: string; person?: string; polarity?: "affirmative" | "negative";
} };

/** All published candidates for a slot contribute; array order never chooses a key. */
export function studyTables(questions: StudyQuestion[], tenses: string[], answers?: Map<string, string[]>): StudyTable[] {
  return tenses.flatMap(tense => conjugationPolarities(tense).flatMap(polarity => {
    const paradigm = conjugationParadigm(tense);
    const persons: readonly (string | null)[] = paradigm.persons.length ? paradigm.persons : [null];
    const slots = persons.map(person => {
      const candidates = questions.filter(q => q.metadata.tense === tense && (q.metadata.person ?? null) === person && q.metadata.polarity === polarity);
      if (!candidates.length) return null;
      return { person, acceptedAnswers: [...new Set(candidates.flatMap(q => answers?.get(q.question_id) ?? []))] };
    });
    if (slots.some(slot => slot === null)) return [];
    return [{ tense, ...(polarity ? { polarity } : {}), slots: slots as StudySlot[] }];
  }));
}

export function studyAnswerStatus(value: string, accepted: readonly string[]) {
  const normalized = normalizeAnswer(value);
  if (!normalized) return "empty";
  return accepted.some(answer => normalizeAnswer(answer) === normalized) ? "correct" : "incorrect";
}

const ESSERE: Record<string, readonly string[]> = {
  "passato prossimo": ["sono", "sei", "è", "siamo", "siete", "sono"],
  "trapassato prossimo": ["ero", "eri", "era", "eravamo", "eravate", "erano"],
  "congiuntivo passato": ["sia", "sia", "sia", "siamo", "siate", "siano"],
  "condizionale passato": ["sarei", "saresti", "sarebbe", "saremmo", "sareste", "sarebbero"],
};
const PERSONS = ["io", "tu", "lui/lei", "noi", "voi", "loro"];
const CLITICS = ["mi", "ti", "si", "ci", "vi", "si"];

/** Classify only exact auxiliary/person + paired participles. Unknown forms stay
 * visible and unclassified. Never manufacture a counterpart or infer a sense. */
export function presentStudyForms(verb: string, tense: string, slot: StudySlot) {
  const masculine: string[] = [], feminine: string[] = [];
  const paired = new Set<string>();
  const index = PERSONS.indexOf(slot.person ?? "");
  const auxiliary = ESSERE[tense]?.[index];
  const maleEnding = index < 3 ? "o" : "i", femaleEnding = index < 3 ? "a" : "e";
  if (auxiliary) for (const answer of slot.acceptedAnswers) {
    const words = normalizeAnswer(answer).split(" ");
    if (verb.endsWith("si")) {
      if (words.shift() !== CLITICS[index]) continue;
    }
    if (words.length !== 2 || words[0] !== auxiliary || !words[1].endsWith(maleEnding)) continue;
    const normalized = normalizeAnswer(answer);
    const counterpart = normalized.slice(0, -1) + femaleEnding;
    const partner = slot.acceptedAnswers.find(form => normalizeAnswer(form) === counterpart);
    if (!partner) continue;
    masculine.push(answer); feminine.push(partner); paired.add(answer); paired.add(partner);
  }
  const remaining = slot.acceptedAnswers.filter(answer => !paired.has(answer));
  // The approved register annotation is restricted to eight audited slots.
  const annotate = verb === "applaudire" && ["presente", "congiuntivo presente"].includes(tense)
    && ["io", "tu", "lui/lei", "loro"].includes(slot.person ?? "");
  const rare = annotate ? remaining.filter(answer => /^applaudisc(?:o|i|e|ono|a|ano)$/u.test(normalizeAnswer(answer))) : [];
  return { masculine, feminine, other: remaining.filter(answer => !rare.includes(answer)), rare };
}

/** Display-only shorthand, reusing the existing conservative gender pairing.
 * Unrelated auxiliaries/stems and all rare variants remain explicit. */
export function compactStudyForms(verb: string, tense: string, slot: StudySlot) {
  const forms = presentStudyForms(verb, tense, slot);
  const pairs = forms.masculine.map((form, index) =>
    `${form.trim()}/${normalizeAnswer(forms.feminine[index]).slice(-1)}`);
  return { primary: [...new Set([...pairs, ...forms.other])], rare: forms.rare };
}
