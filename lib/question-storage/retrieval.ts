import 'server-only';
import { z } from 'zod';
import type { createClient } from '@/lib/supabase/server';
import { createGradingClient } from '@/lib/supabase/grading';
import { selectionFiltersSchema, attemptSizeSchema } from '@/lib/attempts/validation';
import type { PublicQuestion } from '@/lib/quiz/public-question';
import type { ShuffleSettings } from '@/lib/quiz/selection';
export type ReadClient = Awaited<ReturnType<typeof createClient>>;
export class RetrievalError extends Error {
    constructor(public status = 503) { super(status === 409 ? 'Il gruppo è cambiato. Aggiorna la selezione.' : status === 413 ? 'Seleziona meno domande o tempi verbali.' : status === 400 ? 'Controlla i filtri selezionati.' : 'Contenuti non disponibili. Riprova.'); }
}
export const missingReader = (error: {
    code?: string;
} | null) => error?.code === 'PGRST202';
export function readError(error: {
    code?: string;
}) {
    return new RetrievalError(error.code === '40001' ? 409 : error.code === '54000' ? 413 : error.code === '22023' ? 400 : error.code === 'P0002' ? 404 : 503);
}
export const prepareInput = z.strictObject({ editionId: z.uuid(), filters: selectionFiltersSchema, attemptSize: attemptSizeSchema.default('all') });
export const preparationSchema = z.object({ publicationToken: z.uuid(), eligibleCount: z.number().int().nonnegative(), selectedCount: z.number().int().nonnegative(), availableSizes: z.array(attemptSizeSchema), independentSize: z.boolean(), dimensions: z.array(z.string()).optional() });
export type Preparation = z.infer<typeof preparationSchema>;
export async function prepare(client: ReadClient, input: unknown) {
    const parsed = prepareInput.safeParse(input);
    if (!parsed.success)
        throw new RetrievalError(400);
    const { editionId, filters, attemptSize } = parsed.data;
    const { data, error } = await client.rpc('qs_prepare', { target: editionId, filters, attempt_size: attemptSize });
    if (error)
        throw readError(error);
    const result = preparationSchema.safeParse(data);
    if (!result.success)
        throw new RetrievalError();
    return result.data;
}
const dimensions = z.enum(['verb', 'tense', 'person', 'polarity', 'category', 'pronounVariant', 'subtopic']);
export const inventoryInput = z.strictObject({ editionId: z.uuid(), dimension: dimensions, prefix: z.string().max(120).default(''), cursor: z.string().max(180000).optional(), expectedRevision: z.uuid().optional() });
const cursorSchema = z.strictObject({ editionId: z.uuid(), dimension: dimensions, prefix: z.string().max(120), revision: z.uuid(), after: z.string() });
const inventorySchema = z.object({ labels: z.array(z.string().min(1)).max(100).optional(), values: z.array(z.string()).max(100), nextValue: z.string().nullable(), publicationToken: z.uuid() });
export async function inventory(client: ReadClient, input: unknown) {
    const parsed = inventoryInput.safeParse(input);
    if (!parsed.success)
        throw new RetrievalError(400);
    const { editionId, dimension, prefix, cursor, expectedRevision } = parsed.data;
    let after: z.infer<typeof cursorSchema> | undefined;
    if (cursor) {
        try {
            after = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
        }
        catch {
            throw new RetrievalError(400);
        }
        if (after.editionId !== editionId || after.dimension !== dimension || after.prefix !== prefix)
            throw new RetrievalError(400);
        if (expectedRevision && after.revision !== expectedRevision)
            throw new RetrievalError(409);
    }
    const { data, error } = await client.rpc('qs_inventory_page', { target: editionId, dimension, prefix, after_value: after?.after, expected_revision: expectedRevision ?? after?.revision });
    if (error)
        throw readError(error);
    const page = inventorySchema.safeParse(data);
    if (!page.success || (dimension === 'subtopic' && page.data.labels?.length !== page.data.values.length))
        throw new RetrievalError();
    if (expectedRevision && page.data.publicationToken !== expectedRevision)
        throw new RetrievalError(409);
    return { values: page.data.values, ...(dimension === 'subtopic' ? { labels: page.data.labels } : {}), publicationToken: page.data.publicationToken, nextCursor: page.data.nextValue === null ? null : Buffer.from(JSON.stringify({ editionId, dimension, prefix, revision: page.data.publicationToken, after: page.data.nextValue })).toString('base64url') };
}
export async function selectedAttempt(input: {
    editionId: string;
    filters: unknown;
    attemptSize?: unknown;
    expectedCount?: number;
    expectedRevision?: string;
}, factory = createGradingClient) {
    const { data, error } = await factory().rpc('qs_select_attempt', { target: input.editionId, filters: input.filters, attempt_size: input.attemptSize ?? 'all', expected_count: input.expectedCount, expected_revision: input.expectedRevision });
    if (error) {
        if (missingReader(error))
            return null;
        throw readError(error);
    }
    const result = z.object({ revisionId: z.uuid(), edition: z.object({ id: z.uuid(), number: z.number().int().positive(), title: z.string() }), settings: z.object({ shuffleQuestions: z.literal(true), shuffleOptions: z.boolean(), correctionMode: z.literal('after-submit'), questionSelection: z.enum(['one-per-slot', 'all-questions']).optional() }), questions: z.array(z.object({ id: z.string(), type: z.enum(['text-input', 'multiple-choice']), prompt: z.string(), metadata: z.record(z.string(), z.string()), options: z.array(z.object({ id: z.string(), text: z.string() })).optional() })).min(1).max(5000) }).safeParse(data);
    if (!result.success || new Set(result.data.questions.map(q => q.id)).size !== result.data.questions.length)
        throw new RetrievalError();
    return result.data as {
        revisionId: string;
        edition: {
            id: string;
            number: number;
            title: string;
        };
        settings: ShuffleSettings;
        questions: PublicQuestion[];
    };
}
