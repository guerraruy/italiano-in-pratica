import { beforeAll, afterAll, it, expect } from 'vitest';
import type { Client } from 'pg';
import { setup, fixture } from '../fixtures/question-storage-backfill';
let db: Client;
beforeAll(async () => { db = await setup(); });
afterAll(async () => { await db?.end(); });
it('keeps raw stores and helpers default-denied, with exact narrow RPC execution grants', async () => {
    const signatures = ['private.qs_candidates(uuid,boolean,jsonb)', 'private.qs_selection_ids(uuid,boolean,jsonb,jsonb)', 'private.qs_public_items(uuid,boolean,text[])', 'private.qs_read_revision(uuid)'];
    for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const signature of signatures)
            expect((await db.query('select has_function_privilege($1,$2,\'EXECUTE\') allowed', [role, signature])).rows[0].allowed).toBe(false);
        for (const table of ['question_versions', 'question_version_keys', 'revision_question_memberships'])
            expect((await db.query('select has_table_privilege($1,$2,\'SELECT\') allowed', [role, `private.${table}`])).rows[0].allowed).toBe(false);
        expect((await db.query("select has_function_privilege($1,'public.qs_select_attempt(uuid,jsonb,jsonb,uuid,integer)','EXECUTE') allowed", [role])).rows[0].allowed).toBe(role === 'service_role');
        await db.query('begin');
        try {
            await db.query(`set local role ${role}`);
            await expect(db.query('select * from private.question_version_keys')).rejects.toMatchObject({ code: '42501' });
        }
        finally {
            await db.query('rollback');
        }
    }
    const configs = (await db.query("select proconfig from pg_proc where oid in ('public.qs_select_attempt(uuid,jsonb,jsonb,uuid,integer)'::regprocedure,'public.qs_study_items(text,text[])'::regprocedure)")).rows;
    expect(configs.every(r => r.proconfig.includes('search_path=""') && r.proconfig.includes('statement_timeout=15s'))).toBe(true);
});
it('public callers, including admin identities, cannot obtain drafts or keys through summaries', async () => {
    const f = await fixture(db, false);
    for (const sub of [null, '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002']) {
        await db.query('begin');
        try {
            await db.query(`set local role ${sub ? 'authenticated' : 'anon'}`);
            if (sub)
                await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: 'authenticated', sub })]);
            await expect(db.query('select public.qs_prepare($1)', [f.edition])).rejects.toMatchObject({ code: 'P0002' });
        }
        finally {
            await db.query('rollback');
        }
    }
    await db.query('begin');
    try {
        await db.query('set local role anon');
        const result = (await db.query('select public.qs_catalog_page() result')).rows[0].result;
        expect(JSON.stringify(result)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash|Spiegazione protetta/);
        expect(result.groups.some((g: {
            id: string;
        }) => g.id === f.edition)).toBe(false);
    }
    finally {
        await db.query('rollback');
    }
});
it('retains closed readiness and publication gates for dormant version storage', async () => {
    const { foundationFixture } = await import('../fixtures/question-storage');
    const f = await foundationFixture(db);
    await expect(db.query("update private.revision_storage set state='ready',verified_count=0,verified_at=now(),verified_digest=decode(repeat('00',32),'hex') where revision_id=$1", [f.revision])).rejects.toMatchObject({ code: '42501' });
    await expect(db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revision])).rejects.toMatchObject({ code: '23514' });
    await expect(db.query('select public.qs_prepare($1)', [f.edition])).rejects.toMatchObject({ code: 'P0002' });
});
it('keeps ordinary administrator legacy writes working without granting private hash execution', async () => {
    const f = await fixture(db, false);
    await db.query('begin');
    try {
        await db.query('set local role authenticated');
        await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: 'authenticated', sub: '10000000-0000-4000-8000-000000000001' })]);
        await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'LegacyAdminWrite',50,'text-input','Scrivi l’articolo.','{"category":"articoli","subtopic":"uno"}')`, [f.revision]);
        await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) values($1,'LegacyAdminWrite','text-input',array['lo'])", [f.revision]);
    }
    finally {
        await db.query('rollback');
    }
});
