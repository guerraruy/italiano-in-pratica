import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { conjugationParadigm, conjugationPolarities, supportsConjugation } from "@/lib/quiz/conjugation-paradigm";
import type { StudyQuestion } from "@/lib/study/conjugations";

export const studyVerbs = ["andare", "applaudire", "potere", "abituarsi", "appartenere", "volere", "credere", ...Array.from({ length: 74 }, (_, index) => `verbo-sintetico-${index + 1}`)];
export const studyTenses = ["presente", "passato prossimo", "gerundio", "participio passato", "imperativo", "congiuntivo presente"];
export function studyQuestions(verbs = ["andare"], tenses = studyTenses) {
  const keys = new Map<string, string[]>();
  const questions: StudyQuestion[] = verbs.flatMap((verb, v) => tenses.flatMap((tense, t) => {
    if (!supportsConjugation(verb, tense)) return [];
    const persons: readonly (string | undefined)[] = conjugationParadigm(tense).persons.length ? conjugationParadigm(tense).persons : [undefined];
    return conjugationPolarities(tense).flatMap((polarity, pol) => persons.map((person, p) => {
      const question_id = `study-v${v}-t${t}-pol${pol}-p${p}`;
      let answers = ["forma sintetica"];
      if (verb === "andare") {
        if (tense === "presente") answers = [["vado"], ["vai"], ["va"], ["andiamo"], ["andate"], ["vanno"]][p];
        if (tense === "passato prossimo") answers = [`${["sono", "sei", "è", "siamo", "siete", "sono"][p]} andat${p < 3 ? "o" : "i"}`, `${["sono", "sei", "è", "siamo", "siete", "sono"][p]} andat${p < 3 ? "a" : "e"}`];
        if (tense === "gerundio") answers = ["andando"];
        if (tense === "participio passato") answers = ["andato"];
        if (tense === "imperativo") answers = polarity === "affirmative" ? [["va'", "va’", "vai"], ["vada"], ["andiamo"], ["andate"]][p] : [["non andare"], ["non vada"], ["non andiamo"], ["non andate"]][p];
      }
      if (verb === "applaudire" && ["presente", "congiuntivo presente"].includes(tense)) {
        const present = [["applaudisco", "applaudo"], ["applaudisci", "applaudi"], ["applaudisce", "applaude"], ["applaudiamo"], ["applaudite"], ["applaudiscono", "applaudono"]];
        const subjunctive = [["applaudisca", "applauda"], ["applaudisca", "applauda"], ["applaudisca", "applauda"], ["applaudiamo"], ["applaudiate"], ["applaudiscano", "applaudano"]];
        answers = (tense === "presente" ? present : subjunctive)[CONJUGATION_PERSONS.indexOf(person as typeof CONJUGATION_PERSONS[number])];
      }
      keys.set(question_id, answers);
      return { question_id, type: "text-input" as const, metadata: { verb, tense, ...(person ? { person } : {}), ...(polarity ? { polarity } : {}) } };
    }));
  }));
  return { questions, keys };
}
