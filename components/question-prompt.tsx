import { PromptNote, PromptText } from "@/components/prompt-text";
import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";
import { ALL_CONJUGATION_PERSONS, LEGACY_PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import { practiceIt as t } from "@/lib/strings/practice-it";

const identificationTypes = {
  "direct-unstressed": "diretto atono",
  "direct-stressed": "diretto tonico",
  "indirect-unstressed": "indiretto atono",
  "indirect-stressed": "indiretto tonico",
} as const;
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("it-IT") + value.slice(1);
// One existing blank marker, not an arbitrary run of underscores or quoted instruction.
const hasSingleBlank = (value: string) => value.split("___").length === 2 && !value.replace("___", "").includes("_");

function conjugationContext(prompt: string, verb: string, tense: string, person: string): string | null {
  const noContext = [`${capitalize(verb)} al ${tense}: ${person}`, `Coniuga '${verb}' al ${tense}: ${person}`];
  if (noContext.some((template) => prompt === template || prompt === `${template}.`)) return null;

  const prefix = `Completa con ${verb} al ${tense}: `;
  if (!prompt.startsWith(prefix)) return prompt;
  let context = prompt.slice(prefix.length);
  // Only the repository's exact synthetic "a casa" template has a known redundant annotation.
  const annotation = context.match(/^(.+) \(Esercizio [1-9]\d*\)$/u);
  if (annotation?.[1] === `${person} ___ a casa.`) context = annotation[1];
  if (![person, capitalize(person)].some((subject) => context.startsWith(`${subject} `)) || !hasSingleBlank(context)) return prompt;
  return capitalize(context);
}

export function QuestionPrompt({ question, promptId = "question-prompt", heading = false, position }: { question: PublicQuestion; promptId?: string; heading?: boolean; position?: number }) {
  const { main, note } = splitQuestionPrompt(question.prompt);
  const secondaryNote = note !== null ? <PromptNote note={note} /> : null;
  const { category, pronounVariant, verb, tense, person } = question.metadata ?? {};
  const type = category && Object.hasOwn(identificationTypes, category)
    ? identificationTypes[category as keyof typeof identificationTypes] : undefined;
  const variant = pronounVariant && Object.hasOwn(LEGACY_PRONOUN_VARIANTS, pronounVariant)
    ? LEGACY_PRONOUN_VARIANTS[pronounVariant as keyof typeof LEGACY_PRONOUN_VARIANTS] : undefined;
  const typed = question.type === "text-input";
  const identification = typed && type && variant && [variant, `«${variant}»`]
    .some((target) => main === `Scrivi il pronome ${type} per ${target}.`);
  const conjugation = typed && verb && tense && person && ALL_CONJUGATION_PERSONS.includes(person);
  const prefix = "Completa la frase: ";
  const sentence = main.slice(prefix.length);
  // Metadata alone cannot distinguish exercise intent. Limit shortening to this exact
  // pronoun instruction + one blank + complete, capitalized sentence template.
  const completion = typed && type && variant && main.startsWith(prefix)
    && /^\p{Lu}/u.test(sentence) && /[.!?]$/u.test(sentence) && hasSingleBlank(sentence)
    && !sentence.includes("Completa la frase:");

  if (!identification && !conjugation && !completion) return <PromptText prompt={question.prompt} id={promptId} heading={heading} position={position} />;

  const context = conjugation ? conjugationContext(main, verb, tense, person) : null;
  const Main = heading ? "h3" : "p";
  return <div className="mt-5">
    {/* Recognized originals already name the metadata; add a summary only for unfamiliar wording. */}
    <div id={promptId} className="sr-only">
      {conjugation && context === main && <p>{t.conjugationDescription(verb, tense, person)}</p>}
      <Main>{position !== undefined && `${position}. `}{question.prompt}</Main>
    </div>
    <div aria-hidden="true">
      {position !== undefined && <p className="mb-2 font-semibold">{position}.</p>}
      {identification ? <p className="flex flex-wrap items-baseline gap-x-3 gap-y-2 text-xl leading-relaxed">
        <strong className="font-semibold text-primary-ink">{type}</strong>
        <strong className="rounded-md bg-primary-soft px-2 py-1 font-semibold text-primary-ink">{variant}</strong>
      </p> : conjugation ? <>
        <dl className="flex flex-wrap gap-3">
          {[[t.conjugationFields.verb, verb], [t.conjugationFields.tense, tense], [t.conjugationFields.person, person]].map(([label, value]) => <div key={label} className="min-w-0 max-w-full rounded-lg bg-primary-soft px-4 py-3">
            <dt className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{label}</dt>
            <dd className="mt-1 text-xl font-semibold break-words text-primary-ink">{value}</dd>
          </div>)}
        </dl>
        {context !== null && <p className="mt-4 whitespace-pre-wrap text-xl leading-relaxed break-words">{context}</p>}
      </> : <p className="whitespace-pre-wrap text-xl leading-relaxed break-words">{sentence}</p>}
      {secondaryNote}
    </div>
  </div>;
}
