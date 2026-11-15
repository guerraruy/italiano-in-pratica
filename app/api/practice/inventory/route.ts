import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { inventory, RetrievalError } from '@/lib/question-storage/retrieval';
export async function GET(request: NextRequest) {
    try {
        if (request.url.length > 180000 || [...request.nextUrl.searchParams.keys()].some(k => request.nextUrl.searchParams.getAll(k).length !== 1))
            throw new RetrievalError(400);
        return NextResponse.json(await inventory(await createClient(), Object.fromEntries(request.nextUrl.searchParams)), { headers: { 'Cache-Control': 'private, no-store' } });
    }
    catch (error) {
        return NextResponse.json({ error: error instanceof RetrievalError ? error.message : 'Impossibile caricare i filtri. Riprova.' }, { status: error instanceof RetrievalError ? error.status : 503, headers: { 'Cache-Control': 'private, no-store' } });
    }
}
