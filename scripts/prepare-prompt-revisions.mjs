// Offline proposals only. Reads an ignored read-only audit snapshot; never connects
// to a database, saves drafts or publishes. Run from the repository root.
// Usage: node scripts/prepare-prompt-revisions.mjs [ignored-source.json]
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'tmp/import-validation/s-quiz-presentation-01');
const source = realpathSync(resolve(process.argv[2] ?? `${output}/source.json`));
if (!source.startsWith(realpathSync(output) + '/') || !source.endsWith('.json')) throw new Error('Use the ignored task directory.');
// Load the actual TypeScript rules and authoritative server validator, without a
// second implementation or a build dependency. The server-only marker is inert
// in this offline process; no server credential or networking module is loaded.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export{}', shortCircuit: true };
    if (specifier.startsWith('@/')) return next(pathToFileURL(resolve(root, specifier.slice(2) + '.ts')).href, context);
    if (specifier.startsWith('.') && context.parentURL?.startsWith(pathToFileURL(root + '/lib/').href) && !extname(specifier)) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(url)) return next(url.href, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith(pathToFileURL(root + '/lib/').href) && url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText,
    };
    return next(url, context);
  },
});
const { promptProposals, applyPromptProposals, PROMPT_RULE_VERSION } = await import('../lib/quiz/prompt-normalization.ts');
const { validateQuizJson, validateRevisionJson } = await import('../lib/validation/import-schema.ts');
const hash = value => createHash('sha256').update(value).digest('hex');
const sourceBytes = readFileSync(source);
const snapshot = JSON.parse(sourceBytes);
const report = { tool: "prepare-prompt-revisions", toolSha256: hash(readFileSync(fileURLToPath(import.meta.url))), ruleSourceSha256: hash(readFileSync(resolve(root, "lib/quiz/prompt-normalization.ts"))), ruleVersion: PROMPT_RULE_VERSION, sourceSha256: hash(sourceBytes), groups: [] };
for (const group of snapshot.groups) {
  const rows = snapshot.questions.filter(q => q.revision_id === group.active_revision_id);
  const questions = rows.map(row => {
    const key = snapshot.keys.find(k => k.revision_id === row.revision_id && k.question_id === row.question_id);
    if (!key || key.type !== row.type) throw new Error('Missing or mismatched protected key.');
    return { id: row.question_id, type: row.type, prompt: row.prompt, metadata: row.metadata,
      ...(row.type === 'multiple-choice' ? { options: row.options, correctOptionId: key.correct_option_id } : { acceptedAnswers: key.accepted_answers }),
      ...(key.explanation === null ? {} : { explanation: key.explanation }) };
  });
  const original = { schemaVersion: 1, quiz: { slug: group.slug, title: group.title,
    ...(group.description === null ? {} : { description: group.description }), ...(group.level === null ? {} : { level: group.level }) },
    edition: { number: group.number, title: group.revision_title, settings: group.settings }, filters: group.filters, questions };
  const originalValidation = validateRevisionJson(JSON.stringify(original), { mode: 'publish' });
  if (!originalValidation.success) throw new Error(`Source revision fails validation: ${group.id}`);
  const proposals = promptProposals(questions);
  const revised = applyPromptProposals(original);
  const withoutPrompts = document => ({ ...document, questions: document.questions.map(({ prompt, ...q }) => { void prompt; return q; }) });
  if (!isDeepStrictEqual(withoutPrompts(original), withoutPrompts(revised)) || !isDeepStrictEqual(revised, applyPromptProposals(revised))
    || JSON.stringify(revised) !== JSON.stringify(applyPromptProposals(original))) throw new Error('Preservation/determinism/idempotence failure.');
  const safe = proposals.filter(p => p.status === 'safe');
  const result = { groupId: group.id, group: group.display_name || group.revision_title, sourceRevisionId: group.active_revision_id,
    sourceRevisionNumber: group.revision_number, questions: questions.length, subtopics: new Set(questions.map(q => q.metadata.subtopic).filter(Boolean)).size,
    safe: safe.length, review: proposals.filter(p => p.status === 'review').length,
    originalSha256: hash(JSON.stringify(original)), candidateSha256: null, file: null, blocker: null, proposals };
  if (safe.length) {
    const bytes = JSON.stringify(revised);
    const validation = validateQuizJson(bytes, { mode: 'publish' });
    if (!validation.success) result.blocker = validation.errors;
    else {
      const file = `${output}/${group.id}.draft-revision.json`;
      if (file === source) throw new Error('Refusing to overwrite source.');
      writeFileSync(file, bytes + '\n', { mode: 0o600 });
      result.file = file; result.candidateSha256 = hash(readFileSync(file));
    }
  }
  report.groups.push(result);
}
writeFileSync(`${output}/report.json`, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
if (hash(readFileSync(source)) !== hash(sourceBytes)) throw new Error('Source changed.');
console.log(JSON.stringify(report.groups.map(({ proposals, ...summary }) => { void proposals; return summary; }), null, 2));
