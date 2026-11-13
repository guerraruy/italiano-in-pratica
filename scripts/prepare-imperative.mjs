// Offline derivative only. Never connects to Supabase or changes the source.
// Usage: node scripts/prepare-imperative.mjs [source.json] [derivative.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const source = process.argv[2] ?? 'tmp/import-validation/imperativo_77_verbi_616_GRUPPO_SEPARATO.json';
const output = process.argv[3] ?? 'tmp/import-validation/imperativo_77_verbi_616_INCREMENTALE_CONIUGAZIONI.json';
if (resolve(source) === resolve(output)) throw new Error('Il derivato deve avere un percorso diverso dall’originale.');
const bytes = readFileSync(source);
const expectedHash = '27264a3266de9ead4d700275b94b41115cd644f348ec78472073bd2819b49be8';
if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) throw new Error('Originale diverso dalla fonte sottoposta ad audit.');
const data = JSON.parse(bytes);
const persons = ['tu', 'Lei', 'noi', 'voi'];
const excluded = ['potere', 'dovere', 'bastare', 'appartenere'];
const slots = new Set(), verbs = new Set(), changes = [];
const questions = data.questions.map(question => {
  const match = /^Scrivi l’imperativo (affermativo|negativo) di «([^»]+)» per «([^»]+)»/.exec(question.prompt);
  if (!match) throw new Error(`Testo non riconosciuto: ${question.id}`);
  const [, form, verb, person] = match;
  if (!persons.includes(person) || excluded.includes(verb)) throw new Error(`Metadati non ammessi: ${question.id}`);
  const polarity = form === 'affermativo' ? 'affirmative' : 'negative';
  const key = JSON.stringify([verb, person, polarity]);
  if (slots.has(key)) throw new Error(`Slot duplicato: ${key}`);
  slots.add(key); verbs.add(verb);
  const answers = question.acceptedAnswers.filter(answer => answer !== 'dì' && !/applaudisc/.test(answer));
  if (!answers.length) throw new Error(`Risposte mancanti: ${question.id}`);
  if (JSON.stringify(answers) !== JSON.stringify(question.acceptedAnswers)) changes.push({ id: question.id, before: question.acceptedAnswers, after: answers });
  return { ...question, metadata: { verb, tense: 'imperativo', person, polarity }, acceptedAnswers: answers,
    ...(verb === 'applaudire' ? { explanation: `${question.explanation.trim()} Si esercitano le forme correnti senza -isc-.` } : {}) };
});
if (verbs.size !== 77 || slots.size !== 616) throw new Error('Copertura inattesa.');
for (const verb of verbs) for (const person of persons) for (const polarity of ['affirmative', 'negative']) {
  if (!slots.has(JSON.stringify([verb, person, polarity]))) throw new Error(`Slot mancante: ${verb}/${person}/${polarity}`);
}
const derivative = { schemaVersion: 1,
  quiz: { slug: 'ripasso-sintetico', title: 'Coniugazione dei verbi', description: 'Imperativo: aggiunta incrementale a Coniugazioni — Risposta scritta.', level: 'B1/B2' },
  edition: { ...data.edition, title: 'Coniugazioni — Risposta scritta', settings: { ...data.edition.settings, questionSelection: 'one-per-slot' } },
  filters: [{ key: 'verb', label: 'Verbo', values: [...verbs] }, { key: 'tense', label: 'Tempo verbale', values: ['imperativo'] },
    { key: 'polarity', label: 'Forma dell’imperativo', values: ['affirmative', 'negative'] }], questions };
writeFileSync(output, JSON.stringify(derivative));
if (createHash('sha256').update(readFileSync(source)).digest('hex') !== expectedHash) throw new Error('Originale alterato.');
console.log(JSON.stringify({ output, questions: questions.length, verbs: verbs.size, bytes: Buffer.byteLength(JSON.stringify(derivative)), sourceSha256: expectedHash, changes }, null, 2));
