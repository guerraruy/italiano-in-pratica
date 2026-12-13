import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { missingReader, readError } from '@/lib/question-storage/retrieval';
import { groupSchema } from '@/lib/question-storage/catalog';
import type { CatalogQuiz } from './catalog';
import { getCatalog } from './queries';
export async function catalogCategoryPage(cursor?: string) {
    const client = await createClient();
    let after = '';
    if(cursor){try{after=z.strictObject({after:z.string()}).parse(JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'))).after;}catch{throw readError({code:'22023'});}}
    const {data,error}=await client.rpc('qs_categories_page',{after_id:after});
    if(error){if(missingReader(error))return null;throw readError(error);}
    const page=z.object({values:z.array(z.string()).max(100),nextValue:z.string().nullable()}).parse(data);
    if(page.nextValue===after)throw readError({});
    return {ids:page.values,next:page.nextValue?Buffer.from(JSON.stringify({after:page.nextValue})).toString('base64url'):null};
}
export async function categoryPage(category?: string, cursor?: string) {
    const client = await createClient();
    let after: {
        slug: string;
        number: number;
    } | undefined;
    if (cursor) {
        try {
            const value = z.strictObject({ category: z.string(), slug: z.string(), number: z.number().int().nonnegative() }).parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
            if (value.category !== category)
                throw Error();
            after = value;
        }
        catch {
            throw readError({ code: '22023' });
        }
    }
    const { data, error } = await client.rpc('qs_catalog_page', { category, after_slug: after?.slug ?? '', after_number: after?.number ?? 0 });
    if (error) {
        if (missingReader(error))
            return { quizzes: (await getCatalog()).filter(q => category === undefined || q.primaryCategory === category), next: null };
        throw readError(error);
    }
    const page = z.object({ groups: z.array(groupSchema).max(50), next: z.object({ slug: z.string(), number: z.number().int() }).nullable() }).parse(data);
    const quizzes = new Map<string, CatalogQuiz>();
    for (const g of page.groups) {
        let q = quizzes.get(g.slug);
        if (!q) {
            q = { slug: g.slug, title: g.quizTitle, description: g.description, level: g.level, primaryCategory: g.category, topic: g.topic, categories: g.categories, editions: [] };
            quizzes.set(g.slug, q);
        }
        q.editions.push({ number: g.number, title: g.title, displayName: g.displayName, questionCount: g.questionCount, categories: g.categories });
    }
    return { quizzes: [...quizzes.values()], next: page.next ? Buffer.from(JSON.stringify({ category, ...page.next })).toString('base64url') : null };
}
