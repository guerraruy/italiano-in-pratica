import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { splitQuestionData, validateQuizJson } from '../../lib/validation/import-schema';
export const ownedEditions: string[] = [];
export async function retrievalFixture(db: Client, conjugation = false, count = 40, uniqueTopics = false, allPronouns = false, verbs: readonly string[] = ['andare', 'lavarsi']) {
    const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
    const questions: Record<string, unknown>[] = [];
    if(allPronouns){
      for(const pronounVariant of ['io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine'])for(let n=0;n<(pronounVariant==='io'?5:1);n++)questions.push({id:`q-${questions.length}`,type:'text-input',prompt:'Pronome sintetico.',metadata:{category:'direct-unstressed',pronounVariant},acceptedAnswers:['mi','lo']});
      for(const category of ['ne','reflexive-unstressed'])questions.push({id:`q-${questions.length}`,type:'text-input',prompt:'Pronome sintetico.',metadata:{category},acceptedAnswers:['ne','si']});
    }
    else if (conjugation)
        for (const verb of verbs)
            for (const tense of ['presente', 'passato prossimo', 'gerundio', 'imperativo']) {
                const persons = tense === 'gerundio' ? [null] : tense === 'imperativo' ? ['tu', 'Lei', 'noi', 'voi'] : ['io', 'tu', 'lui/lei', 'noi', 'voi', 'loro'];
                for (const polarity of tense === 'imperativo' ? ['affirmative', 'negative'] : [null])
                    for (const person of persons)
                        for (let n = 0; n < (person ? 3 : 1); n++)
                            questions.push({ id: `q-${questions.length}`, type: 'text-input', prompt: 'Coniugazione sintetica.', metadata: { verb, tense, ...(person ? { person } : {}), ...(polarity ? { polarity } : {}) }, acceptedAnswers: [`forma-${questions.length}`, `alternativa-${questions.length}`] });
            }
    else
        for (let n = 0; n < count; n++)
            questions.push({ id: `q-${n}`, type: 'text-input', prompt: `Completa la frase ${n}.`, metadata: { category: 'articoli', subtopic: uniqueTopics ? `argomento-${String(n).padStart(4, '0')}` : n === count - 1 ? 'ultimo' : 'primo' }, acceptedAnswers: ['lo', 'il'], explanation: 'RISPOSTA_PROTETTA_SQS05' });
    const doc = { schemaVersion: 1, quiz: { slug: `retrieval-${quiz}`, title: 'Verifica selettiva' }, edition: { number: 1, title: 'Verifica selettiva', settings: { shuffleQuestions: true, shuffleOptions: false, correctionMode: 'after-submit', ...(allPronouns?{questionSelection:'all-questions'}:{}) } }, filters: [], questions };
    const valid = validateQuizJson(JSON.stringify(doc), { mode: 'publish', limits: { maxQuestions: 6000, maxBytes: 2097152 } });
    if (!valid.success)
        throw Error(JSON.stringify(valid.errors));
    await db.query('begin');
    try {
        await db.query('insert into public.quizzes(id,slug,title,primary_category) values($1,$2,$3,$4)', [quiz, doc.quiz.slug, doc.quiz.title, allPronouns?'pronouns':conjugation ? 'conjugation' : 'grammar:articoli']);
        await db.query('insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)', [edition, quiz]);
        await db.query('insert into public.edition_revisions(id,edition_id,number,title,settings) values($1,$2,1,$3,$4)', [revision, edition, doc.edition.title, doc.edition.settings]);
        const rows = valid.data.questions.map((question, position) => ({ ...splitQuestionData(question), position }));
        for (const row of rows) {
            const q = row.publicQuestion, a = row.protectedAnswer;
            await db.query('insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values($1,$2,$3,$4,$5,$6,$7)', [revision, q.id, row.position, q.type, q.prompt, q.metadata, q.type === 'multiple-choice' ? JSON.stringify(q.options) : null]);
            await db.query('insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation) values($1,$2,$3,$4,$5)', [revision, q.id, q.type, a.type === 'text-input' ? a.acceptedAnswers : null, a.explanation ?? null]);
        }
        await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [revision]);
        await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
        await db.query('commit');
    }
    catch (error) {
        await db.query('rollback');
        throw error;
    }
    ownedEditions.push(edition);
    return { quiz, edition, revision, questions: valid.data.questions };
}
