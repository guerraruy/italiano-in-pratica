import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { inventory, RetrievalError } from '@/lib/question-storage/retrieval';
export async function GET(request: NextRequest) {
    try {
        const params = request.nextUrl.searchParams;
        if (request.url.length > 180000 || [...params.keys()].some(k => !['prefix', 'cursor'].includes(k) || params.getAll(k).length !== 1))
            throw new RetrievalError(400);
        const page = await inventory(await createClient(), { editionId: '30000000-0000-4000-8000-000000000001', dimension: 'verb', ...Object.fromEntries(params) });
        return NextResponse.json(page, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    catch (error) {
        return NextResponse.json({ error: error instanceof RetrievalError ? error.message : 'Impossibile caricare i verbi.' }, { status: error instanceof RetrievalError ? error.status : 503, headers: { 'Cache-Control': 'private, no-store' } });
    }
}
