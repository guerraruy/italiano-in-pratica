import "server-only";

import { subtopicIdentifier, subtopicOptions } from "@/lib/quiz/subtopics";
import { Buffer } from "node:buffer";
import { z } from "zod";
import {
  ALL_CONJUGATION_PERSONS,
  IMPERATIVE_POLARITIES,
  FILTER_KEYS,
  PRONOUN_CATEGORIES,
  PRONOUN_SUBJECTS,
  LEGACY_PRONOUN_VARIANTS,
  PRONOUN_VARIANTS,
} from "@/lib/quiz/metadata";
import { conjugationParadigm, supportsConjugation } from "@/lib/quiz/conjugation-paradigm";
import { getConjugationCoverage } from "@/lib/quiz/conjugation-coverage";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import type { PublicQuestion } from "@/lib/quiz/public-question";

export const DEFAULT_IMPORT_LIMITS = { maxBytes: 2 * 1024 * 1024, maxQuestions: 5000 } as const;
// Legacy full-document snapshots only. Versions collections use bounded batches, not this total cap.
export const DEFAULT_REVISION_LIMITS = { maxBytes: 2 * 1024 * 1024, maxQuestions: 6000 } as const;
export type ImportLimits = { maxBytes: number; maxQuestions: number };
type Path = (string | number)[];
export type ValidationIssue = { path: string; message: string };

// Preserve text verbatim: validation must not alter accents, apostrophes or content.
const text = z.string().refine((value) => value.trim().length > 0, "Inserisci un testo non vuoto.");
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, "Usa un identificatore con lettere ASCII, numeri, trattini o trattini bassi.");
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Usa uno slug con lettere minuscole, numeri e trattini.");
const filterText = text.refine((value) => value === value.trim(), "Rimuovi gli spazi iniziali e finali dal valore del filtro.");
const comparableLabel = (label: string) => label.normalize("NFC").replace(/\s+/gu, " ").toLocaleLowerCase("it-IT");
export const metadataSchemaV1 = z.strictObject({
  category: filterText.optional(),
  subtopic: subtopicIdentifier.optional(),
  verb: filterText.optional(),
  tense: filterText.optional(),
  person: z.enum(ALL_CONJUGATION_PERSONS).optional(),
  polarity: z.enum(IMPERATIVE_POLARITIES).optional(),
  pronounVariant: z.enum(Object.keys(PRONOUN_VARIANTS) as [keyof typeof PRONOUN_VARIANTS, ...Array<keyof typeof PRONOUN_VARIANTS>]).optional(),
}).superRefine((metadata, ctx) => {
  const conjugation = [metadata.verb, metadata.tense, metadata.person, metadata.polarity].some((value) => value !== undefined);
  if (conjugation) {
    for (const key of ["verb", "tense"] as const) {
      if (metadata[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "Per una coniugazione specifica verbo e tempo o forma verbale." });
    }
    const paradigm = conjugationParadigm(metadata.tense ?? "");
    if (metadata.person !== undefined && !(paradigm.persons as readonly string[]).includes(metadata.person)) ctx.addIssue({ code: "custom", path: ["person"], message: "Persona non ammessa per questo paradigma verbale." });
    if (metadata.tense === "imperativo") {
      if (metadata.polarity === undefined) ctx.addIssue({ code: "custom", path: ["polarity"], message: "Specifica affirmative o negative per l’imperativo." });
      if (metadata.verb && !supportsConjugation(metadata.verb, metadata.tense)) ctx.addIssue({ code: "custom", path: ["verb"], message: "Questo verbo non è disponibile all’imperativo." });
    } else if (metadata.polarity !== undefined) ctx.addIssue({ code: "custom", path: ["polarity"], message: "La polarità è ammessa solo per l’imperativo." });
    const impersonal = metadata.tense !== undefined && conjugationParadigm(metadata.tense).id === "impersonal-single-form";
    if (impersonal && metadata.person !== undefined) ctx.addIssue({ code: "custom", path: ["person"], message: "Questa forma impersonale non ammette una persona: ometti person." });
    if (!impersonal && metadata.person === undefined) ctx.addIssue({ code: "custom", path: ["person"], message: "Per una coniugazione personale specifica la persona." });
  }
  const pronounCategory = metadata.category !== undefined && Object.hasOwn(PRONOUN_SUBJECTS, metadata.category);
  if (metadata.pronounVariant !== undefined && !pronounCategory) {
    ctx.addIssue({ code: "custom", path: ["category"], message: "Scegli una categoria dei pronomi supportata." });
  }
  if (metadata.category !== undefined && Object.hasOwn(PRONOUN_CATEGORIES, metadata.category) && metadata.pronounVariant === undefined) {
    ctx.addIssue({ code: "custom", path: ["pronounVariant"], message: "Specifica la variante del pronome." });
  }
  if (metadata.category === "ne" && metadata.pronounVariant !== undefined) {
    ctx.addIssue({ code: "custom", path: ["pronounVariant"], message: "La particella ne è invariabile: ometti la variante del pronome." });
  }
  if (metadata.category !== undefined && Object.hasOwn(PRONOUN_CATEGORIES, metadata.category)
    && metadata.pronounVariant === "loro") {
    ctx.addIssue({ code: "custom", path: ["pronounVariant"], message: "Specifica loro-masculine o loro-feminine per questa categoria." });
  }
  if (conjugation && (pronounCategory || metadata.pronounVariant !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["pronounVariant"], message: "Mantieni distinte le varianti dei pronomi dalle persone della coniugazione." });
  }
});

const questionBase = {
  id: identifier,
  prompt: text,
  metadata: metadataSchemaV1.optional(),
  explanation: text.optional(),
};
export const questionSchemaV1 = z.discriminatedUnion("type", [
  z.strictObject({
    ...questionBase,
    type: z.literal("multiple-choice"),
    options: z.array(z.strictObject({ id: identifier, text })).min(2, "Inserisci almeno due opzioni."),
    correctOptionId: identifier,
  }).superRefine((question, ctx) => {
    const ids = new Set<string>();
    question.options.forEach((option, index) => {
      if (ids.has(option.id)) ctx.addIssue({ code: "custom", path: ["options", index, "id"], message: "Identificatore dell'opzione duplicato nella domanda." });
      ids.add(option.id);
    });
    if (!ids.has(question.correctOptionId)) ctx.addIssue({ code: "custom", path: ["correctOptionId"], message: "La risposta corretta deve indicare un'opzione esistente." });
  }),
  z.strictObject({
    ...questionBase,
    type: z.literal("text-input"),
    acceptedAnswers: z.array(text).min(1, "Inserisci almeno una risposta accettata."),
  }),
]);

export function createQuizSchemaV1(maxQuestions: number = DEFAULT_IMPORT_LIMITS.maxQuestions) {
  return z.strictObject({
    schemaVersion: z.literal(1, "Versione dello schema non supportata: usa 1."),
    quiz: z.strictObject({ slug, title: text, description: text.optional(), level: filterText.optional() }),
    edition: z.strictObject({
      number: z.number().int().positive(),
      title: text,
      settings: z.strictObject({
        questionSelection: z.enum(["one-per-slot", "all-questions"]).optional(),
        shuffleQuestions: z.boolean(),
        shuffleOptions: z.boolean(),
        correctionMode: z.literal("after-submit", "Le correzioni sono disponibili solo dopo l'invio del test."),
      }),
    }),
    filters: z.array(z.strictObject({
      key: z.enum(FILTER_KEYS),
      label: text,
      values: z.array(filterText).min(1, "Inserisci almeno un valore del filtro."),
      labels: z.array(z.strictObject({ value: subtopicIdentifier, label: filterText })).optional(),
    })),
    questions: z.array(questionSchemaV1).min(1, "Inserisci almeno una domanda.").max(maxQuestions, `Il limite è di ${maxQuestions} domande per importazione.`),
  }).superRefine((quiz, ctx) => {
    const add = (path: Path, message: string) => ctx.addIssue({ code: "custom", path, message });
    const category = primaryCategory(quiz.questions[0]?.metadata);
    quiz.questions.forEach((question, index) => {
      const current = primaryCategory(question.metadata);
      if (!current) add(["questions", index, "metadata", "category"], "Specifica la categoria grammaticale della domanda.");
      else if (category && current !== category) add(["questions", index, "metadata"], "Un gruppo deve contenere un solo argomento. Importa gli altri argomenti in test separati.");
    });
    if (category === "conjugation" && quiz.edition.settings.questionSelection === "all-questions") {
      add(["edition", "settings", "questionSelection"], "Le coniugazioni richiedono one-per-slot: una domanda per persona o una sola forma impersonale.");
    }
    if (quiz.questions.some((q) => q.metadata?.category && Object.hasOwn(PRONOUN_SUBJECTS, q.metadata.category)
      && !Object.hasOwn(PRONOUN_CATEGORIES, q.metadata.category)) && quiz.edition.settings.questionSelection !== "all-questions") {
      add(["edition", "settings", "questionSelection"], "Per questi argomenti scegli all-questions: non sono previsti otto posti obbligatori.");
    }
    const ids = new Set<string>();
    quiz.questions.forEach((question, index) => {
      if (ids.has(question.id)) add(["questions", index, "id"], `Identificatore della domanda duplicato: «${question.id}».`);
      ids.add(question.id);
    });
    const keys = new Set<string>();
    quiz.filters.forEach((filter, filterIndex) => {
      if (keys.has(filter.key)) add(["filters", filterIndex, "key"], "Filtro duplicato.");
      keys.add(filter.key);
      if (filter.labels !== undefined && filter.key !== "subtopic") add(["filters", filterIndex, "labels"], "Le etichette sono disponibili solo per i sottoargomenti.");
      const labelled = new Set<string>();
      const labels = new Set<string>();
      filter.labels?.forEach((item, i) => {
        if (labelled.has(item.value) || !filter.values.includes(item.value)) add(["filters", filterIndex, "labels", i, "value"], "Identificatore duplicato o assente dai valori del filtro.");
        const label = comparableLabel(item.label);
        if (labels.has(label)) add(["filters", filterIndex, "labels", i, "label"], "Etichetta ambigua: usa un nome distinto per ogni sottoargomento.");
        labelled.add(item.value); labels.add(label);
      });
      if (filter.key === "subtopic") {
        const effective = filter.values.map(value => filter.labels?.find(item => item.value === value)?.label ?? value.replaceAll("-", " "));
        if (new Set(effective.map(comparableLabel)).size !== effective.length) add(["filters", filterIndex, "labels"], "Etichette dei sottoargomenti ambigue: usa nomi distinti.");
      }
      const values = new Set<string>();
      filter.values.forEach((value, valueIndex) => {
        const path = ["filters", filterIndex, "values", valueIndex];
        if (filter.key === "subtopic" && !subtopicIdentifier.safeParse(value).success) add(path, "Identificatore del sottoargomento non valido.");
        if (values.has(value)) add(path, "Valore del filtro duplicato.");
        values.add(value);
        if (filter.key === "person" && !ALL_CONJUGATION_PERSONS.some((person) => person === value)) add(path, "Persona della coniugazione non valida.");
        if (filter.key === "polarity" && !IMPERATIVE_POLARITIES.some(p => p === value)) add(path, "Polarità dell’imperativo non valida.");
        if (filter.key === "pronounVariant" && !Object.hasOwn(PRONOUN_VARIANTS, value)) add(path, "Variante del pronome non valida.");
      });
      quiz.questions.forEach((question, questionIndex) => {
        const value = question.metadata?.[filter.key];
        if ((filter.key === "subtopic" || (filter.key === "polarity" && question.metadata?.tense !== "imperativo")) && value === undefined) return;
        if (value === undefined || !values.has(value)) add(["questions", questionIndex, "metadata", filter.key], "Specifica un valore presente nel filtro dichiarato.");
      });
    });
    if (quiz.questions.some(question => question.metadata?.subtopic !== undefined)) {
      const options = subtopicOptions(quiz.questions.map(question => question.metadata ?? {}), quiz.filters);
      if (new Set(options.map(option => comparableLabel(option.label))).size !== options.length) {
        add(["filters"], "Etichette dei sottoargomenti ambigue: usa nomi distinti anche da Senza sottoargomento.");
      }
    }
  });
}

export const quizSchemaV1 = createQuizSchemaV1();
export type QuizImportV1 = z.infer<typeof quizSchemaV1>;
export type ImportedQuestion = QuizImportV1["questions"][number];
export type ProtectedAnswer = { questionId: string; explanation?: string } & (
  | { type: "multiple-choice"; correctOptionId: string }
  | { type: "text-input"; acceptedAnswers: string[] }
);

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((result, part) => typeof part === "number" ? `${result}[${part}]` : `${result}${result ? "." : ""}${String(part)}`, "") || "$";
}

function completenessIssues(quiz: QuizImportV1): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: Path, message: string) => issues.push({ path: formatPath(path), message });
  for (const { verb, tense, polarity, path, missingPersons, paradigm, questionCount } of getConjugationCoverage(quiz).combinations) {
    if (paradigm === "impersonal-single-form" && questionCount !== 1) {
      add(path, `La combinazione «${verb} / ${tense}» richiede esattamente una domanda impersonale; presenti: ${questionCount}.`);
    }
    for (const person of missingPersons) {
      add(path, `La combinazione «${verb} / ${tense}${polarity ? ` / ${polarity === "affirmative" ? "Affermativo" : "Negativo"}` : ""}» richiede almeno una domanda per «${person}»; nessuna presente.`);
    }
  }
  for (const [category, label] of Object.entries(PRONOUN_CATEGORIES)) {
    const questions = quiz.questions.filter((question) => question.metadata?.category === category);
    const filterIndex = quiz.filters.findIndex((filter) => filter.key === "category" && filter.values.includes(category));
    if (questions.length === 0 && filterIndex < 0) continue;
    for (const [variant, variantLabel] of Object.entries(LEGACY_PRONOUN_VARIANTS)) {
      if (!questions.some((question) => question.metadata?.pronounVariant === variant)) {
        const path = filterIndex >= 0 ? ["filters", filterIndex, "values", quiz.filters[filterIndex].values.indexOf(category)] : ["questions", quiz.questions.indexOf(questions[0]), "metadata", "pronounVariant"];
        add(path, `La categoria «${label}» richiede almeno una domanda per «${variantLabel}»; nessuna presente.`);
      }
    }
  }
  quiz.filters.forEach((filter, index) => filter.values.forEach((value, valueIndex) => {
    if (!quiz.questions.some((question) => question.metadata?.[filter.key] === value)) add(["filters", index, "values", valueIndex], "Questo valore del filtro non ha domande: completa la raccolta o rimuovi il valore.");
  }));
  if (!quiz.edition.settings.shuffleQuestions) add(["edition", "settings", "shuffleQuestions"], "Imposta true: ogni nuovo tentativo deve mescolare le domande, anche quando riprovi.");
  return issues;
}

export type ImportValidationResult =
  | { success: true; data: QuizImportV1; warnings: ValidationIssue[] }
  | { success: false; errors: ValidationIssue[]; warnings: ValidationIssue[] };

/** Server entry point for file/paste JSON and serialized editor snapshots. */
export function validateQuizJson(
  json: string,
  { mode, limits: overrides }: { mode: "draft" | "publish"; limits?: Partial<ImportLimits> },
): ImportValidationResult {
  const limits = { ...DEFAULT_IMPORT_LIMITS, ...overrides };
  for (const value of Object.values(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error("I limiti di importazione devono essere interi positivi sicuri.");
  }
  const failure = (path: string, message: string): ImportValidationResult => ({ success: false, errors: [{ path, message }], warnings: [] });
  if (Buffer.byteLength(json, "utf8") > limits.maxBytes) return failure("$", `Il file supera il limite di ${limits.maxBytes} byte. Riduci le dimensioni del JSON.`);
  let input: unknown;
  try { input = JSON.parse(json); } catch { return failure("$", "JSON non valido. Controlla virgolette, virgole e parentesi."); }
  const parsed = createQuizSchemaV1(limits.maxQuestions).safeParse(input, {
    error: (issue) => {
      if (issue.code === "unrecognized_keys") return "Campo non supportato: rimuovilo o verifica il nome nella guida JSON.";
      if (issue.code === "invalid_union") return "Tipo di domanda non supportato: usa multiple-choice o text-input.";
      if (issue.code === "invalid_value") return "Valore non supportato: verifica i valori ammessi nella guida JSON.";
      if (issue.code === "too_small") return "Valore troppo piccolo o elenco vuoto: inserisci un valore valido.";
      if (issue.code === "too_big") return "Valore troppo grande: riducilo entro i limiti consentiti.";
      return "Campo obbligatorio mancante o tipo non valido: verifica la guida JSON.";
    },
  });
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.flatMap((issue) => issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => ({ path: formatPath([...issue.path, key]), message: issue.message }))
        : [{ path: formatPath(issue.path), message: issue.message }]),
      warnings: [],
    };
  }
  const issues = completenessIssues(parsed.data);
  if (mode === "publish" && issues.length) return { success: false, errors: issues, warnings: [] };
  return { success: true, data: parsed.data, warnings: issues };
}

/** Explicit allowlists prevent accidental answer leakage through object spreading. */
export function splitQuestionData(question: ImportedQuestion): { publicQuestion: PublicQuestion; protectedAnswer: ProtectedAnswer } {
  const metadata = question.metadata;
  const base = {
    id: question.id,
    prompt: question.prompt,
    ...(metadata ? { metadata: {
      ...(metadata.subtopic !== undefined ? { subtopic: metadata.subtopic } : {}),
      ...(metadata.category !== undefined ? { category: metadata.category } : {}),
      ...(metadata.verb !== undefined ? { verb: metadata.verb } : {}),
      ...(metadata.tense !== undefined ? { tense: metadata.tense } : {}),
      ...(metadata.person !== undefined ? { person: metadata.person } : {}),
      ...(metadata.polarity !== undefined ? { polarity: metadata.polarity } : {}),
      ...(metadata.pronounVariant !== undefined ? { pronounVariant: metadata.pronounVariant } : {}),
    } } : {}),
  };
  const privateBase = { questionId: question.id, ...(question.explanation !== undefined ? { explanation: question.explanation } : {}) };
  if (question.type === "multiple-choice") return {
    publicQuestion: { ...base, type: question.type, options: question.options.map((option) => ({ id: option.id, text: option.text })) },
    protectedAnswer: { ...privateBase, type: question.type, correctOptionId: question.correctOptionId },
  };
  return {
    publicQuestion: { ...base, type: question.type },
    protectedAnswer: { ...privateBase, type: question.type, acceptedAnswers: [...question.acceptedAnswers] },
  };
}

/** Stored/edited/merged snapshots only; incoming files always use validateQuizJson. */
export function validateRevisionJson(json: string, options: { mode: "draft" | "publish" }): ImportValidationResult {
  return validateQuizJson(json, { ...options, limits: DEFAULT_REVISION_LIMITS });
}
