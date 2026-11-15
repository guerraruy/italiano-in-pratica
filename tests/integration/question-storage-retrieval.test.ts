import { beforeAll, afterAll, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { Client } from 'pg';
import { setup, fixture, copyRevision, certify, finish } from '../fixtures/question-storage-backfill';
let db: Client;
beforeAll(async () => { db = await setup(); });
afterAll(async () => { const { ownedEditions } = await import('../fixtures/question-storage-retrieval'); await db.query("update public.quiz_editions set visibility='unpublished' where id=any($1::uuid[])", [ownedEditions]); await db?.end(); });
it('selects only public items, prepares exact counts and pages actual inventory', async () => {
    const f = await fixture(db);
    const result = (await db.query('select public.qs_select_attempt($1) result', [f.edition])).rows[0].result;
    expect(result.questions.map((q: {
        id: string;
    }) => q.id)).toEqual(['Choice', 'Text']);
    expect(JSON.stringify(result)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash/);
    expect((await db.query('select public.qs_prepare($1,$2,$3) result', [f.edition, {}, '24'])).rows[0].result).toMatchObject({ selectedCount: 2, independentSize: true });
    const page = (await db.query("select public.qs_inventory_page($1,'subtopic','',null,1) result", [f.edition])).rows[0].result;
    expect(page.values).toHaveLength(1);
    expect(page.nextValue).toBe(page.values[0]);
    const next = (await db.query("select public.qs_inventory_page($1,'subtopic','',$2,1) result", [f.edition, page.nextValue])).rows[0].result;
    expect([...page.values, ...next.values].sort()).toEqual(['due', 'uno']);
});
it('uses the original certified immutable versions with no activation or answer projection', async () => {
    const f = await fixture(db);
    await copyRevision(db, f.revision);
    await finish(db, await certify(db, f.revision));
    const legacy = (await db.query("select private.qs_selection_ids($1,false,'{}') ids", [f.revision])).rows[0].ids;
    const versions = (await db.query("select private.qs_selection_ids($1,true,'{}') ids", [f.revision])).rows[0].ids;
    expect(versions).toEqual(legacy);
    expect((await db.query('select private.qs_public_items($1,true,$2) result', [f.revision, versions])).rows[0].result.map((q: {
        id: string;
    }) => q.id)).toEqual(legacy);
    expect((await db.query('select backend from private.revision_storage where revision_id=$1', [f.revision])).rows[0].backend).toBe('legacy');
});
it('preserves six-person conjugation selection and one-verb study', async () => {
    const edition = '30000000-0000-4000-8000-000000000001';
    const result = (await db.query('select public.qs_select_attempt($1,$2) result', [edition, { verb: ['andare'], tense: ['presente'] }])).rows[0].result;
    expect(result.questions).toHaveLength(6);
    expect(new Set(result.questions.map((q: {
        metadata: {
            person: string;
        };
    }) => q.metadata.person)).size).toBe(6);
    const study = (await db.query("select public.qs_study_items('andare',array['presente']) result")).rows[0].result;
    await expect(db.query('select public.qs_prepare($1,$2)',[edition,{polarity:['affirmative']}])).rejects.toMatchObject({code:'22023'});
    expect(study.items).toHaveLength(30);
    expect(study.items.every((q: {
        metadata: {
            verb: string;
            tense: string;
        };
        acceptedAnswers: string[];
    }) => q.metadata.verb === 'andare' && q.metadata.tense === 'presente' && q.acceptedAnswers.length)).toBe(true);
});
it('matches eligible IDs and coverage through certified companions, including imperative and reflexive variants', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const { filterQuestions, selectQuestions } = await import('../../lib/quiz/selection');
    const f = await retrievalFixture(db, true);
    await copyRevision(db, f.revision);
    await finish(db, await certify(db, f.revision));
    const source=(await db.query("select prosrc from pg_proc where oid='private.qs_candidates(uuid,boolean,jsonb)'::regprocedure")).rows[0].prosrc as string;
    const statement=source.match(/return query([\s\S]*);\s*end;/i)?.[1]??source;
    const sql=statement.replace(/\btarget\b/g,'$1::uuid').replace(/\buse_versions\b/g,'$2::boolean').replace(/\bfilters\b/g,'$3::jsonb');
    const plans:unknown[]=[];
    for(const versions of [false,true])for(const filters of [{verb:['andare'],tense:['presente'],person:['io']},{tense:['passato prossimo']},{verb:['andare'],tense:['imperativo'],polarity:['negative']}]){
      const plan=(await db.query('explain (analyze,buffers,format json) '+sql,[f.revision,versions,filters])).rows[0]['QUERY PLAN'][0];
      expect(plan.Plan['Actual Rows']).toBe(filters.person?3:filters.polarity?12:36);plans.push({versions,filters,plan});
    }
    const historical=(await db.query(`explain (analyze,buffers,format json) select k.accepted_answers from private.revision_question_memberships m join private.question_versions v on v.version_id=m.version_id and v.edition_id=m.edition_id join private.question_version_keys k on k.version_id=v.version_id and k.edition_id=v.edition_id where m.revision_id=$1 and m.question_id=any($2::text[])`,[f.revision,[f.questions[0].id,f.questions[3].id]])).rows[0]['QUERY PLAN'][0];
    expect(historical.Plan['Actual Rows']).toBe(2);
    const {writeFileSync}=await import('node:fs');writeFileSync(`/private/tmp/iip-sqs05-selective-plans-${f.revision}.json`,JSON.stringify({fixtureQuestions:f.questions.length,plans,historical}),{mode:0o600,flag:'wx'});
    for (const filters of [{ verb: ['andare'], tense: ['passato prossimo'] }, { verb: ['lavarsi'], tense: ['imperativo'], polarity: ['negative'] }, { verb: ['andare'], tense: ['gerundio', 'presente'], polarity: ['affirmative'] }] as const) {
        const expected = filterQuestions(f.questions, filters).map(q => q.id).sort();
        for (const versions of [false, true]) {
            const actual = (await db.query('select question_id from private.qs_candidates($1,$2,$3)', [f.revision, versions, filters])).rows.map(q => q.question_id).sort();
            expect(actual).toEqual(expected);
            const selected = (await db.query('select private.qs_selection_ids($1,$2,$3) ids', [f.revision, versions, filters])).rows[0].ids;
            expect(selected).toHaveLength(selectQuestions(f.questions, filters, fakeSettings).length);
            expect(selected.every((id: string) => expected.includes(id))).toBe(true);
        }
    }
    for (const versions of [false, true]) {
        await db.query('select setseed(0.25)');
        const seen = new Set<string>();
        for (let n = 0; n < 36; n++) {
            const ids = (await db.query('select private.qs_selection_ids($1,$2,$3,$4) ids', [f.revision, versions, { verb: ['andare'], tense: ['presente'] }, '"all"'])).rows[0].ids;
            ids.forEach((id: string) => seen.add(id));
            expect(new Set(ids).size).toBe(6);
        }
        expect(seen.size).toBe(18);
        for (const size of [12, 24])
            expect((await db.query('select private.qs_selection_ids($1,$2,$3,$4) ids', [f.revision, versions, {}, JSON.stringify(size)])).rows[0].ids).toHaveLength(size);
        for (const filters of [{ polarity:['both'] }, { person: ['io'] }, { verb: ['absent'] }, { verb: [] }, { tense: ['imperativo'], person: ['Lei'], polarity: ['negative'] }])
            await expect(db.query('select private.qs_selection_ids($1,$2,$3)', [f.revision, versions, filters])).rejects.toMatchObject({ code: '22023' });
    }
}, 60000);
const fakeSettings = { shuffleQuestions: true, shuffleOptions: false };
it('samples across the entire eligible union beyond the PostgREST page limit and bounds responses', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const f = await retrievalFixture(db, false, 1005);
    await db.query('select setseed(0.1)');
    let late = false;
    let lower = 0;
    for (let n = 0; n < 40; n++) {
        const result = (await db.query('select public.qs_select_attempt($1,$2,$3) result', [f.edition, {}, '24'])).rows[0].result;
        expect(result.questions).toHaveLength(24);
        expect(new Set(result.questions.map((q: {
            id: string;
        }) => q.id)).size).toBe(24);
        for (const q of result.questions) {
            const index = Number(q.id.slice(2));
            if (index >= 1000)
                late = true;
            if (index < 502)
                lower++;
        }
        expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(262144);
    }
    expect(late).toBe(true);
    expect(lower).toBeGreaterThan(300);
    expect(lower).toBeLessThan(650);
    const selected = (await db.query('select public.qs_select_attempt($1,$2) result', [f.edition, { subtopic: ['ultimo'] }])).rows[0].result;
    expect(selected.questions.map((q: {
        id: string;
    }) => q.id)).toEqual(['q-1004']);
    expect((await db.query('select public.qs_select_attempt($1) result', [f.edition])).rows[0].result.questions).toHaveLength(1005);
    await db.query('analyze public.revision_questions');
    const source = (await db.query("select prosrc from pg_proc where oid='private.qs_candidates(uuid,boolean,jsonb)'::regprocedure")).rows[0].prosrc as string;
    const statement=source.match(/return query([\s\S]*);\s*end;/i)?.[1]??source;
    const query = statement.replace(/\btarget\b/g, '$1::uuid').replace(/\buse_versions\b/g, '$2::boolean').replace(/\bfilters\b/g, '$3::jsonb');
    const plan = (await db.query('explain (analyze,buffers,format json) ' + query, [f.revision, false, { category: ['articoli'], subtopic: ['ultimo'] }])).rows[0]['QUERY PLAN'][0];
    expect(plan.Plan['Actual Rows']).toBe(1);
    const nodes: Record<string, unknown>[] = [];
    const visit = (node: Record<string, unknown>) => { nodes.push(node); for (const child of (node.Plans ?? []) as Record<string, unknown>[])
        visit(child); };
    visit(plan.Plan);
    const { writeFileSync } = await import('node:fs');
    let publicPlan;
    await db.query('begin');
    try {
        await db.query('set local role anon');
        publicPlan = (await db.query(`explain (analyze,buffers,format json) select question_id from public.revision_questions where revision_id=$1 and md5(metadata->>'category')=md5('articoli') and metadata->>'category'='articoli' and md5(metadata->>'subtopic')=md5('ultimo') and metadata->>'subtopic'='ultimo'`, [f.revision])).rows[0]['QUERY PLAN'][0];
    }
    finally {
        await db.query('rollback');
    }
    expect(publicPlan.Plan['Actual Rows']).toBe(1);
    writeFileSync(`/private/tmp/iip-sqs05-plan-${f.revision}.json`, JSON.stringify({ fixtureQuestions: 1005, owner: plan, anon: publicPlan }), { mode: 0o600, flag: 'wx' });
}, 60000);
it('preserves legacy pronoun slots and rejects forged or stale requests', async () => {
    const edition = '30000000-0000-4000-8000-000000000003';
    const result = (await db.query('select public.qs_select_attempt($1) result', [edition])).rows[0].result;
    expect(result.questions).toHaveLength(32);
    await expect(db.query('select public.qs_select_attempt($1,$2,$3,$4)', [edition, {}, '"all"', '40000000-0000-4000-8000-000000000001'])).rejects.toMatchObject({ code: '40001' });
    for (const filters of [{ unknown: ['x'] }, { category: [] }, { family: ['conjugation'] }, { polarity: ['both'] }, { subtopic: ['__unassigned'] }])
        await expect(db.query('select public.qs_prepare($1,$2)', [edition, filters])).rejects.toMatchObject({ code: '22023' });
});
it('pages more than 100 actual values without truncation and rejects stale publication cursors', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const f = await retrievalFixture(db, false, 105, true);
    const values: string[] = [];
    let after: string | null = null;
    do {
        const page: {
            values: string[];
            nextValue: string | null;
        } = (await db.query("select public.qs_inventory_page($1,'subtopic','',$2,100,$3) result", [f.edition, after, f.revision])).rows[0].result;
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(131072);
        values.push(...page.values);
        after = page.nextValue;
    } while (after);
    expect(values).toHaveLength(105);
    expect(new Set(values).size).toBe(105);
    await expect(db.query("select public.qs_inventory_page($1,'subtopic','',null,100,$2)", [f.edition, '40000000-0000-4000-8000-000000000001'])).rejects.toMatchObject({ code: '40001' });
});
it('applies the forward reader migration without changing original content, history, grants, routines or guards', async () => {
    const { forwardDatabase, historyMigration } = await import('../fixtures/question-storage-history');
    const { original } = await import('../fixtures/question-storage-backfill');
    const { readFileSync } = await import('node:fs');
    const fixture = await forwardDatabase(db);
    try {
        await fixture.db.query(readFileSync(`supabase/migrations/${historyMigration}`, 'utf8'));
        const before = await original(fixture.db);
        await fixture.db.query('begin');
        await fixture.db.query(readFileSync('supabase/migrations/20261115030000_selective_question_retrieval.sql', 'utf8'));
        await fixture.db.query('commit');
        const after = await original(fixture.db);
        for (const k of ['data', 'policies', 'constraints'] as const)
            expect(after[k]).toEqual(before[k]);
        expect(after.functions.filter(f => before.functions.some(b => b.oid === f.oid))).toEqual(before.functions);
        expect(after.grants.filter(f => before.grants.some(b => b.oid === f.oid))).toEqual(before.grants);
        expect((await fixture.db.query("select count(*)::int n from private.revision_storage")).rows[0].n).toBe(0);
    }
    finally {
        await fixture.close();
    }
}, 60000);
it('refuses oversized All before public content resolution while numerical starts remain bounded', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const f = await retrievalFixture(db, false, 5001);
    expect((await db.query('select public.qs_prepare($1) result', [f.edition])).rows[0].result.selectedCount).toBe(5001);
    await expect(db.query('select public.qs_select_attempt($1)', [f.edition])).rejects.toMatchObject({ code: '54000' });
    expect((await db.query('select public.qs_select_attempt($1,$2,$3) result', [f.edition, {}, '24'])).rows[0].result.questions).toHaveLength(24);
}, 60000);
it('pages more than 50 published groups without dropping family-local identities', async () => {
    const { retrievalFixture, ownedEditions } = await import('../fixtures/question-storage-retrieval');
    const f = await retrievalFixture(db, false, 1);
    await db.query('begin');
    try {
        await db.query('insert into public.quiz_editions(id,quiz_id,number) select gen_random_uuid(),$1,n from generate_series(2,53) n', [f.quiz]);
        await db.query(`insert into public.edition_revisions(id,edition_id,number,title,settings)
          select gen_random_uuid(),e.id,1,'Gruppo '||e.number,r.settings from public.quiz_editions e cross join public.edition_revisions r where e.quiz_id=$1 and e.number>1 and r.id=$2`, [f.quiz, f.revision]);
        await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) select r.id,'same-logical-id',0,'text-input','Articolo sintetico.','{"category":"articoli"}' from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where e.quiz_id=$1 and e.number>1`, [f.quiz]);
        await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) select r.id,'same-logical-id','text-input',array['lo'] from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where e.quiz_id=$1 and e.number>1`, [f.quiz]);
        await db.query(`update public.edition_revisions r set status='published',published_at=now() from public.quiz_editions e where e.id=r.edition_id and e.quiz_id=$1 and e.number>1`, [f.quiz]);
        await db.query(`update public.quiz_editions e set visibility='published',active_revision_id=r.id from public.edition_revisions r where r.edition_id=e.id and e.quiz_id=$1 and e.number>1`, [f.quiz]);
        await db.query('commit');
    } catch (error) { await db.query('rollback'); throw error; }
    ownedEditions.push(...(await db.query('select id from public.quiz_editions where quiz_id=$1 and number>1', [f.quiz])).rows.map(r => r.id));
    const first = (await db.query('select public.qs_catalog_page(null,\'\',0,50,$1) result', [`retrieval-${f.quiz}`])).rows[0].result;
    expect(first.groups).toHaveLength(50);
    const second = (await db.query('select public.qs_catalog_page(null,$1,$2,50,$3) result', [first.next.slug, first.next.number, `retrieval-${f.quiz}`])).rows[0].result;
    expect(second.groups).toHaveLength(3); expect(second.next).toBeNull();
    expect(new Set([...first.groups, ...second.groups].map((g: { id: string }) => g.id)).size).toBe(53);
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThan(131072);
});
it('keeps all-questions pronouns, unequal variant pools and reflexive/ne subjects independent',async()=>{
  const {retrievalFixture}=await import('../fixtures/question-storage-retrieval');const f=await retrievalFixture(db,false,40,false,true);
  await copyRevision(db,f.revision);await finish(db,await certify(db,f.revision));
  for(const versions of [false,true]){
    expect((await db.query('select private.qs_selection_ids($1,$2,$3) ids',[f.revision,versions,{}])).rows[0].ids).toHaveLength(14);
    expect((await db.query('select private.qs_selection_ids($1,$2,$3) ids',[f.revision,versions,{category:['direct-unstressed'],pronounVariant:['io']}])).rows[0].ids).toHaveLength(5);
    expect((await db.query('select private.qs_selection_ids($1,$2,$3,$4) ids',[f.revision,versions,{},'12'])).rows[0].ids).toHaveLength(12);
    expect((await db.query('select private.qs_selection_ids($1,$2,$3) ids',[f.revision,versions,{category:['ne','reflexive-unstressed']}])).rows[0].ids).toHaveLength(2);
  }
});
it('fails explicitly on an individually unrepresentable inventory value instead of looping or truncating it',async()=>{
    const {foundationFixture}=await import('../fixtures/question-storage');const {ownedEditions}=await import('../fixtures/question-storage-retrieval');const f=await foundationFixture(db,'legacy','conjugation');ownedEditions.push(f.edition);
    await db.query('begin');try{
      for(const [position,person] of ['io','tu','lui/lei','noi','voi','loro'].entries()){
        await db.query("insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,$2,$3,'text-input','Coniuga.', $4)",[f.revision,`long-${position}`,position,{verb:'v'.repeat(50000),tense:'presente',person}]);
        await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) values($1,$2,'text-input',array['forma'])",[f.revision,`long-${position}`]);
      }
      await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1",[f.revision]);await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2",[f.revision,f.edition]);await db.query('commit');
    }catch(error){await db.query('rollback');throw error;}
    await expect(db.query("select public.qs_inventory_page($1,'verb')",[f.edition])).rejects.toMatchObject({code:'54000'});
});
it('pages the category catalog itself without loading every group into the root page',async()=>{
    const {ownedEditions}=await import('../fixtures/question-storage-retrieval');
    await db.query('begin');let editions:string[]=[];
    try{
      const quizzes=(await db.query("insert into public.quizzes(id,slug,title,primary_category) select gen_random_uuid(),'qs05-category-'||gen_random_uuid(),'Categoria sintetica','grammar:categoria-'||lpad(n::text,4,'0') from generate_series(1,105) n returning id")).rows.map(r=>r.id);
      editions=(await db.query('insert into public.quiz_editions(id,quiz_id,number) select gen_random_uuid(),id,1 from unnest($1::uuid[]) id returning id',[quizzes])).rows.map(r=>r.id);
      await db.query(`insert into public.edition_revisions(id,edition_id,number,title,settings) select gen_random_uuid(),id,1,'Gruppo sintetico','{"shuffleQuestions":true,"shuffleOptions":false,"correctionMode":"after-submit"}' from unnest($1::uuid[]) id`,[editions]);
      await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) select r.id,'q',0,'text-input','Completa.',jsonb_build_object('category',substr(q.primary_category,9)) from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id where e.id=any($1::uuid[])`,[editions]);
      await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) select r.id,'q','text-input',array['forma'] from public.edition_revisions r where r.edition_id=any($1::uuid[])`,[editions]);
      await db.query("update public.edition_revisions set status='published',published_at=now() where edition_id=any($1::uuid[])",[editions]);
      await db.query("update public.quiz_editions e set visibility='published',active_revision_id=r.id from public.edition_revisions r where r.edition_id=e.id and e.id=any($1::uuid[])",[editions]);
      await db.query('commit');ownedEditions.push(...editions);
    }catch(error){await db.query('rollback');throw error;}
    const values:string[]=[];let after='';
    do{const page:{values:string[];nextValue:string|null}=(await db.query('select public.qs_categories_page($1) result',[after])).rows[0].result;expect(page.values.length).toBeLessThanOrEqual(100);expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(131072);values.push(...page.values);after=page.nextValue??'';}while(after);
    expect(new Set(values).size).toBe(values.length);expect(values.filter(v=>v.startsWith('grammar:categoria-'))).toHaveLength(105);
});

it('structurally separates the independent verb label and samples exactly one of three candidates per person', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const { filterQuestions, selectQuestions } = await import('../../lib/quiz/selection');
    const f = await retrievalFixture(db, true, 40, false, false, ['independent']);
    await copyRevision(db, f.revision);
    await finish(db, await certify(db, f.revision));
    const filters = { verb: ['independent'], tense: ['presente'] };
    const expected = filterQuestions(f.questions, filters);
    expect(expected).toHaveLength(18);
    expect(selectQuestions(f.questions, filters, fakeSettings)).toHaveLength(6);
    const prepared = (await db.query('select public.qs_prepare($1,$2) result', [f.edition, filters])).rows[0].result;
    expect(prepared).toMatchObject({ eligibleCount: 6, selectedCount: 6, independentSize: false, availableSizes: ['all'] });
    await db.query('begin');
    try {
        await db.query('set local role anon');
        expect((await db.query('select public.qs_prepare($1,$2) result', [f.edition, filters])).rows[0].result).toEqual(prepared);
    } finally { await db.query('rollback'); }
    for (const versions of [false, true]) {
        const blocks = (await db.query('select * from private.qs_blocks($1,$2,$3)', [f.revision, versions, filters])).rows;
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toMatchObject({ block: ['independent', 'presente', null], size: 6, is_independent: false });
        await db.query('select setseed(0.25)');
        const seen = new Set<string>();
        for (let draw = 0; draw < 36; draw++) {
            const ids: string[] = versions
                ? (await db.query('select private.qs_selection_ids($1,true,$2) ids', [f.revision, filters])).rows[0].ids
                : (await db.query('select public.qs_select_attempt($1,$2,$3,$4,6) result', [f.edition, filters, '"all"', f.revision])).rows[0].result.questions.map((q: { id: string }) => q.id);
            expect(ids).toHaveLength(6);
            expect(new Set(ids).size).toBe(6);
            expect(new Set(expected.filter(q => ids.includes(q.id)).map(q => q.metadata?.person)).size).toBe(6);
            ids.forEach(id => seen.add(id));
        }
        expect([...seen].sort()).toEqual(expected.map(q => q.id).sort());
        const twoTenses = { verb: ['independent'], tense: ['presente', 'passato prossimo'] };
        expect((await db.query('select private.qs_selection_ids($1,$2,$3,\'12\') ids', [f.revision, versions, twoTenses])).rows[0].ids).toHaveLength(12);
    }
    const numericFilters = { verb: ['independent'], tense: ['presente', 'passato prossimo'] };
    expect((await db.query("select public.qs_prepare($1,$2,'12') result", [f.edition, numericFilters])).rows[0].result).toMatchObject({ selectedCount: 12, independentSize: false });
    expect((await db.query("select public.qs_select_attempt($1,$2,'12',$3,12) result", [f.edition, numericFilters, f.revision])).rows[0].result.questions).toHaveLength(12);
    for (const polarity of ['affirmative', 'negative']) {
        const imperative = { verb: ['independent'], tense: ['imperativo'], polarity: [polarity] };
        expect((await db.query('select public.qs_prepare($1,$2) result', [f.edition, imperative])).rows[0].result.selectedCount).toBe(4);
        const questions = (await db.query('select public.qs_select_attempt($1,$2) result', [f.edition, imperative])).rows[0].result.questions;
        expect(questions).toHaveLength(4);
        expect(questions.every((q: { metadata: { polarity: string } }) => q.metadata.polarity === polarity)).toBe(true);
        expect(questions.map((q: { metadata: { person: string } }) => q.metadata.person).sort()).toEqual(['Lei', 'noi', 'tu', 'voi']);
    }
    expect((await db.query('select public.qs_select_attempt($1,$2) result', [f.edition, { verb: ['independent'], tense: ['imperativo'] }])).rows[0].result.questions).toHaveLength(8);
}, 60000);

it('retains independent question behavior and separates typed independent and conjugation blocks', async () => {
    const { retrievalFixture } = await import('../fixtures/question-storage-retrieval');
    const independent = await retrievalFixture(db, false, 18);
    const conjugation = await retrievalFixture(db, true, 40, false, false, ['independent']);
    expect((await db.query('select public.qs_prepare($1) result', [independent.edition])).rows[0].result).toMatchObject({ selectedCount: 18, independentSize: true });
    expect((await db.query('select public.qs_select_attempt($1) result', [independent.edition])).rows[0].result.questions.map((q: { id: string }) => q.id)).toEqual(independent.questions.map(q => q.id));
    const numeric = (await db.query("select public.qs_select_attempt($1,'{}','12') result", [independent.edition])).rows[0].result.questions;
    expect(numeric).toHaveLength(12);
    expect(new Set(numeric.map((q: { id: string }) => q.id)).size).toBe(12);
    // Published groups cannot mix primary categories. Combine legal groups' actual
    // block records to exercise the same typed chooser without bypassing guards.
    const mixed = (await db.query(`select jsonb_agg(jsonb_build_object('block',block,'size',size,'independent',is_independent)) blocks from (
        select * from private.qs_blocks($1,false,'{}') union all
        select * from private.qs_blocks($2,false,'{"verb":["independent"],"tense":["presente"]}')
    ) b`, [independent.revision, conjugation.revision])).rows[0].blocks;
    expect(mixed).toEqual(expect.arrayContaining([
        { block: ['articoli'], size: 18, independent: true },
        { block: ['independent', 'presente', null], size: 6, independent: false },
    ]));
    expect((await db.query('select private.qs_choose_blocks($1,null) blocks', [JSON.stringify(mixed)])).rows[0].blocks).toEqual(mixed);
    await expect(db.query('select private.qs_choose_blocks($1,12)', [JSON.stringify(mixed)])).rejects.toMatchObject({ code: '22023' });
});
