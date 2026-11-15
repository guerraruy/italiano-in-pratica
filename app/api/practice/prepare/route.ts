import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { prepare, RetrievalError } from '@/lib/question-storage/retrieval';
import { readAttemptInput, checkAttemptOrigin } from '@/lib/attempts/http';
export async function POST(request: NextRequest) {
    try {
        checkAttemptOrigin(request);
        return NextResponse.json(await prepare(await createClient(), await readAttemptInput(request)), { headers: { 'Cache-Control': 'private, no-store' } });
    }
    catch (error) {
        return NextResponse.json({ error: error instanceof RetrievalError ? error.message : 'Impossibile preparare il test. Riprova.' }, { status: error instanceof RetrievalError ? error.status : 400, headers: { 'Cache-Control': 'private, no-store' } });
    }
}
