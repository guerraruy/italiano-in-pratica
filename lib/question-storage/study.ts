import 'server-only';
import { z } from 'zod';
import { missingReader, inventory, readError, type ReadClient } from './retrieval';
import { studyTables, type StudyData, type StudyQuestion } from '@/lib/study/conjugations';
import { createGradingClient } from '@/lib/supabase/grading';
const group = '30000000-0000-4000-8000-000000000001';
const item = z.object({ question_id: z.string(), type: z.literal('text-input'), metadata: z.object({ verb: z.string(), tense: z.string(), person: z.string().optional(), polarity: z.enum(['affirmative', 'negative']).optional() }), acceptedAnswers: z.array(z.string()).min(1) });
export async function selectiveStudy(client: ReadClient, verb: string | undefined, tenses: string[], factory = createGradingClient): Promise<(StudyData & {
    nextCursor?: string | null;
}) | null> {
    const available = verb ? await client.rpc('qs_study_availability', { verb }) : await client.rpc('qs_inventory_page', { target: group, dimension: 'verb' });
    if (available.error) {
        if (missingReader(available.error))
            return null;
        throw readError(available.error);
    }
    if (!verb) {
        const page = await inventory(client, { editionId: group, dimension: 'verb' });
        return { verbs: page.values, verb: null, tenses: [], tables: [], nextCursor: page.nextCursor };
    }
    const parsed = z.object({ tenses: z.array(z.string()).max(24), publicationToken: z.uuid() }).safeParse(available.data);
    if (!parsed.success)
        throw readError({});
    if (tenses.some(t => !parsed.data.tenses.includes(t)))
        throw readError({ code: '22023' });
    let tables: StudyData['tables'] = [];
    if (tenses.length) {
        const { data, error } = await factory().rpc('qs_study_items', { verb, tenses });
        if (error)
            throw readError(error);
        const selected = z.object({ publicationToken: z.uuid(), items: z.array(item).max(1000) }).safeParse(data);
        if (!selected.success || selected.data.publicationToken !== parsed.data.publicationToken || selected.data.items.some(q => q.metadata.verb !== verb || !tenses.includes(q.metadata.tense)))
            throw readError({ code: '40001' });
        tables = studyTables(selected.data.items as StudyQuestion[], tenses, new Map(selected.data.items.map(q => [q.question_id, q.acceptedAnswers])));
        if (tables.length !== tenses.reduce((n, t) => n + (t === 'imperativo' ? 2 : 1), 0))
            throw readError({ code: '22023' });
    }
    const { data: current, error } = await client.from('quiz_editions').select('id').eq('id', group).eq('visibility', 'published').eq('active_revision_id', parsed.data.publicationToken).maybeSingle();
    if (error)
        throw readError(error);
    if (!current)
        throw readError({ code: '40001' });
    return { verbs: [], verb, tenses: parsed.data.tenses, tables };
}
