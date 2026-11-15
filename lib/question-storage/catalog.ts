import 'server-only';
import { z } from 'zod';
import { missingReader, readError, type ReadClient } from './retrieval';
import type { CatalogQuiz } from '@/lib/catalog/catalog';
export const groupSchema = z.object({ slug: z.string(), quizTitle: z.string(), description: z.string().nullable(), level: z.string().nullable(), category: z.string(), number: z.number().int().positive(), displayName: z.string().nullable(), title: z.string(), questionCount: z.number().int().nonnegative(), categories: z.array(z.string()), topic: z.string().nullable() });
export async function selectiveCatalog(client: ReadClient, slug?: string, number?: number): Promise<CatalogQuiz[] | null> {
    const quizzes = new Map<string, CatalogQuiz>();
    let cursor: {
        slug: string;
        number: number;
    } | null = slug && number ? { slug, number: number - 1 } : null;
    do {
        const { data, error } = await client.rpc('qs_catalog_page', { after_slug: cursor?.slug ?? '', after_number: cursor?.number ?? 0, selected_slug: slug, page_size: number ? 1 : 50 });
        if (error) {
            if (missingReader(error))
                return null;
            throw readError(error);
        }
        const parsed = z.object({ groups: z.array(groupSchema).max(50), next: z.object({ slug: z.string(), number: z.number().int() }).nullable() }).safeParse(data);
        if (!parsed.success)
            throw readError({});
        for (const group of parsed.data.groups) {
            let quiz = quizzes.get(group.slug);
            if (!quiz) {
                quiz = { slug: group.slug, title: group.quizTitle, description: group.description, level: group.level, primaryCategory: group.category, topic: group.topic, categories: [], editions: [] };
                quizzes.set(group.slug, quiz);
            }
            quiz.editions.push({ number: group.number, title: group.title, displayName: group.displayName, questionCount: group.questionCount, categories: group.categories });
            quiz.categories = [...new Set([...quiz.categories, ...group.categories])];
        }
        if (cursor && parsed.data.next && cursor.slug === parsed.data.next.slug && cursor.number === parsed.data.next.number)
            throw readError({});
        cursor = parsed.data.next;
    } while (cursor && !number);
    return [...quizzes.values()];
}
