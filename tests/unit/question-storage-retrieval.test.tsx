import { describe, it, expect, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { inventory, prepare, RetrievalError } from '@/lib/question-storage/retrieval';
import { orderSelectedQuestions } from '@/lib/quiz/selection';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SelectivePractice } from '@/components/selective-practice';
const edition = '30000000-0000-4000-8000-000000000001', revision = '40000000-0000-4000-8000-000000000001';
it('retains exact constant-RNG retry ordering without mutating source questions or options', () => {
    const questions = [{ id: 'a', type: 'text-input' as const, prompt: 'Primo', metadata: { category: 'articoli' } }, { id: 'b', type: 'text-input' as const, prompt: 'Secondo', metadata: { category: 'articoli' } }];
    const original = structuredClone(questions);
    const settings = { shuffleQuestions: true, shuffleOptions: false };
    const first = orderSelectedQuestions(questions, settings, () => 0.5);
    const next = orderSelectedQuestions(questions, settings, () => 0.5, first.map(q => q.id));
    expect(next.map(q => q.id)).toEqual([first[1].id, first[0].id]);
    expect(questions).toEqual(original);
});
it('binds inventory cursors to exact publication, group, dimension and search', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { values: ['andare'], nextValue: 'andare', publicationToken: revision }, error: null });
    const client = { rpc } as unknown as Parameters<typeof inventory>[0];
    const first = await inventory(client, { editionId: edition, dimension: 'verb', prefix: 'a' });
    await inventory(client, { editionId: edition, dimension: 'verb', prefix: 'a', cursor: first.nextCursor! });
    expect(rpc).toHaveBeenLastCalledWith('qs_inventory_page', expect.objectContaining({ expected_revision: revision, after_value: 'andare' }));
    for (const input of [{ dimension: 'tense', prefix: 'a' }, { dimension: 'verb', prefix: 'b' }])
        await expect(inventory(client, { editionId: edition, ...input, cursor: first.nextCursor! })).rejects.toMatchObject({ status: 400 });
    await expect(inventory(client, { editionId: edition, dimension: 'verb', cursor: 'garbage' })).rejects.toMatchObject({ status: 400 });
});
it('rejects malformed preparations and translates SQL failures without provider details', async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: '40001', message: 'PRIVATE_SQL' } }) } as unknown as Parameters<typeof prepare>[0];
    await expect(prepare(client, { editionId: edition, filters: {}, attemptSize: 24 })).rejects.toMatchObject({ status: 409 });
    await expect(prepare(client, { editionId: edition, filters: { sql: 'forged' } })).rejects.toBeInstanceOf(RetrievalError);
});
describe('paged preparation', () => {
    it('preserves selections when loading more values and sends only confirmed filters/counts', async () => {
        const requests: Record<string, unknown>[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (url === '/api/practice/prepare') {
                const body = JSON.parse(init!.body as string);
                requests.push(body);
                return new Response(JSON.stringify({ publicationToken: revision, eligibleCount: 12, selectedCount: body.attemptSize === 'all' ? 12 : Math.min(12, body.attemptSize), availableSizes: [12, 24, 48, 'all'], independentSize: true }));
            }
            const params = new URL(url, 'http://localhost').searchParams;
            return new Response(JSON.stringify({ values: params.has('cursor') ? ['secondo'] : ['primo'], nextCursor: params.has('cursor') ? null : 'next' }));
        }));
        try {
            render(<SelectivePractice editionId={edition} selective={{ category: 'grammar:articoli' }}><h1>Gruppo</h1></SelectivePractice>);
            const user = userEvent.setup();
            await screen.findByRole('button', { name: 'Inizia il test' });
            await user.click(screen.getByRole('checkbox', { name: 'Tutti' }));
            await user.click(await screen.findByRole('checkbox', { name: 'primo' }));
            await user.click(screen.getByRole('button', { name: 'Altri valori' }));
            await user.click(await screen.findByRole('checkbox', { name: 'secondo' }));
            expect(screen.getByRole('checkbox', { name: 'primo' })).toBeChecked();
            expect(requests.at(-1)?.filters).toEqual({ subtopic: ['primo', 'secondo'] });
        }
        finally {
            vi.unstubAllGlobals();
        }
    });
});
it('keeps provider details out of preparation feedback and supports a safe retry',async()=>{
    let failed=false;
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
      if(url==='/api/practice/prepare'){
        if(!failed){failed=true;throw new Error('PRIVATE_PROVIDER_ENGLISH');}
        return new Response(JSON.stringify({publicationToken:revision,eligibleCount:1,selectedCount:1,availableSizes:[12,24,48,'all'],independentSize:true,dimensions:[]}));
      }
      return new Response(JSON.stringify({values:[],nextCursor:null}));
    }));
    try{
      render(<SelectivePractice editionId={edition} selective={{category:'grammar:articoli'}}/>);
      expect(await screen.findByRole('alert')).toHaveTextContent('Controlla i filtri selezionati e riprova.');
      expect(screen.queryByText(/PRIVATE_PROVIDER_ENGLISH/)).not.toBeInTheDocument();
      await userEvent.setup().click(screen.getByRole('button',{name:'Riprova'}));
      expect(await screen.findByRole('button',{name:'Inizia il test'})).toBeEnabled();
    }finally{vi.unstubAllGlobals();}
});
