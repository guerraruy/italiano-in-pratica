// Exact-ID content adapter for the reviewed 28 -> 32 -> 40 migration route.
// Hosted use requires an exact target binding and a pre-existing verified admin.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const tables = [
  'public.quizzes', 'public.quiz_editions', 'public.edition_revisions',
  'public.edition_lifecycle_metadata', 'public.category_display_settings',
  'public.revision_questions', 'public.revision_answer_keys',
  'private.question_versions', 'private.question_version_keys',
  'private.revision_storage', 'private.revision_question_memberships',
  'private.revision_filter_definitions', 'private.revision_filter_values',
  'private.revision_summaries', 'private.revision_inventory', 'private.revision_slot_counts',
  'private.revision_validation', 'private.revision_validation_errors',
  'private.import_batches', 'private.draft_copy_jobs',
  'private.certification_progress', 'private.certification_pages', 'private.publication_receipts',
];
const actors = ['edited_by', 'actor_id', 'initiated_by', 'lifecycle_by'];
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const canonical = x => Array.isArray(x) ? x.map(canonical) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canonical(x[k])])) : x;
const literal = x => `'${JSON.stringify(x).replaceAll("'", "''")}'::jsonb`;
const insert = (table, rows) => rows.length ? `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table},${literal(rows)}) ON CONFLICT DO NOTHING;` : '';

export function captureContent(workdir) {
  const source = 'supabase_db_italiano-in-pratica';
  const [container] = JSON.parse(execFileSync('docker', ['inspect', source], { encoding: 'utf8' }));
  if (container.Config.Labels['com.supabase.cli.project'] !== 'italiano-in-pratica' ||
      JSON.stringify(container.NetworkSettings.Ports['5432/tcp']) !== JSON.stringify([{ HostIp: '127.0.0.1', HostPort: '55322' }])) throw Error('LOCAL read-only source binding mismatch.');
  const query = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='60s'; SELECT jsonb_build_object(${tables.map(t => `'${t}',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"),'[]'::jsonb) FROM ${t} t)`).join(',')},
    'historyCounts',jsonb_build_array((SELECT count(*) FROM auth.users),(SELECT count(*) FROM public.profiles),(SELECT count(*) FROM public.attempts),(SELECT count(*) FROM public.attempt_answers))); COMMIT;`;
  const snapshot = JSON.parse(execFileSync('docker', ['exec', source, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-c', query], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));
  const manifest = JSON.parse(readFileSync('docs/evidence/release-content-2026-11-25.json', 'utf8'));
  if (snapshot['public.quiz_editions'].length !== 5 || snapshot['public.edition_revisions'].length !== 25) throw Error('Source scope drift.');
  for (const revision of manifest.revisions) {
    const header = snapshot['public.edition_revisions'].find(r => r.id === revision.id);
    const memberships = snapshot['private.revision_question_memberships'].filter(m => m.revision_id === revision.id).sort((a,b) => a.position-b.position);
    const versions = new Map(snapshot['private.question_versions'].map(v => [v.version_id,v]));
    const keys = new Map(snapshot['private.question_version_keys'].map(k => [k.version_id,k]));
    const questions = memberships.map(m => {
      const v = versions.get(m.version_id), k = keys.get(m.version_id);
      if (!v || !k || v.edition_id !== m.edition_id || v.question_id !== m.question_id) throw Error('Broken source version/key chain.');
      return Object.fromEntries(Object.entries({ id:m.question_id,type:v.type,prompt:v.prompt,metadata:v.metadata,options:v.options,correctOptionId:k.correct_option_id,acceptedAnswers:k.accepted_answers,explanation:k.explanation }).filter(([,v]) => v !== null));
    });
    if (!header || questions.length !== revision.questionCount || digest(canonical({ questions, settings:header.settings, filters:header.filters, title:header.title })) !== revision.contentSha256) throw Error('Approved source content drift.');
  }
  const receipt = { sourceContainerId:container.Id, contentSha256:digest(snapshot), counts:Object.fromEntries(tables.map(t => [t,snapshot[t].length])), historyCounts:snapshot.historyCounts };
  writeFileSync(resolve(workdir, 'content-snapshot.json'), JSON.stringify(snapshot), { mode:0o600, flag:'wx' });
  writeFileSync(resolve(workdir, 'source-receipt.json'), JSON.stringify(receipt,null,2), { mode:0o600, flag:'wx' });
  return { snapshot, receipt };
}

async function transferContent({ snapshot, status, project, workdir, stage, cli, verifiedAdminId, verifiedAdminEmail }) {
  const url = new URL(status.DB_URL);
  const disposable = url.hostname === '127.0.0.1' && url.port === '55422' && status.API_URL === 'http://127.0.0.1:55421' && /^iip-staging-rehearsal-[a-f0-9]{12}$/.test(project) && !verifiedAdminId;
  const ref = 'yphlaxjfmxznplaagmxf';
  const staging = project === ref && /^[a-f0-9-]{36}$/.test(verifiedAdminId ?? '') && typeof verifiedAdminEmail === 'string' &&
    ((url.hostname === `db.${ref}.supabase.co` && url.username === 'postgres') ||
      (url.hostname.endsWith('.pooler.supabase.com') && url.username === `postgres.${ref}`));
  if (url.protocol !== 'postgresql:' || url.pathname !== '/postgres' || url.search || url.hash || (!disposable && !staging)) throw Error('Exact disposable/staging target binding required.');
  const db = new pg.Client({ connectionString:status.DB_URL, connectionTimeoutMillis:5000, ...(staging ? {ssl:{rejectUnauthorized:true}} : {}) });
  await db.connect();
  let actor;
  const auditMap = new Map();
  const mapped = row => Object.fromEntries(Object.entries(row).map(([k,v]) => {
    if (actors.includes(k) && v !== null) { auditMap.set(v,actor); return [k,actor]; }
    return [k,v];
  }));
  const rows = (table, revision) => snapshot[table].filter(r => revision === undefined || r.revision_id === revision).map(mapped);
  const transaction = async sql => {
    await db.query('BEGIN');
    try {
      await db.query("SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='5s'");
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor]);
      await db.query(sql);
      await db.query('COMMIT');
    } catch(error) { await db.query('ROLLBACK'); throw error; }
  };
  const put = async (table, list) => {
    const pageWrite = async page => {
      const missing = `SELECT EXISTS(SELECT * FROM jsonb_populate_recordset(NULL::${table},${literal(page)}) EXCEPT SELECT * FROM ${table}) missing`;
      if (!(await db.query(missing)).rows[0].missing) return;
      await transaction(insert(table,page));
      if ((await db.query(missing)).rows[0].missing) throw Error(`Existing target rows differ: ${table}`);
    };
    let page = [], bytes = 0;
    for (const row of list) {
      const size = Buffer.byteLength(JSON.stringify(row));
      if (page.length && (page.length >= 500 || bytes + size > 524288)) { await pageWrite(page); page=[]; bytes=0; }
      page.push(row); bytes+=size;
    }
    if (page.length) await pageWrite(page);
  };
  try {
    // Hosted identities must already be independently verified and provisioned.
    // Only the disposable branch may create its own supported Auth fixture.
    const existing = (await db.query("SELECT u.id FROM auth.users u JOIN public.profiles p ON p.id=u.id WHERE u.email=$1 AND u.email_confirmed_at IS NOT NULL AND p.role='admin' AND p.approval_status='approved'",[staging ? verifiedAdminEmail : 'migration-rehearsal@example.invalid'])).rows;
    if (staging && (existing.length !== 1 || existing[0].id !== verifiedAdminId ||
      (await db.query('SELECT session_user,current_user')).rows.some(r => r.session_user !== 'postgres' || r.current_user !== 'postgres'))) throw Error('Verified target admin/owner binding failed.');
    if (existing.length === 1) actor=existing[0].id;
    else {
      if (staging) throw Error('Real staging administrator required.');
      const auth = createClient(status.API_URL,status.SERVICE_ROLE_KEY,{ auth:{ persistSession:false,autoRefreshToken:false } });
      const result = await auth.auth.admin.createUser({ email:'migration-rehearsal@example.invalid', email_confirm:true });
      if (result.error || !result.data.user) throw Error('Disposable Auth bootstrap failed.');
      actor = result.data.user.id;
    }
    if (!existing.length) {
      const provisioned = await db.query("UPDATE public.profiles p SET role='admin',approval_status='approved',updated_at=now() WHERE p.id=$1 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p.id AND u.email_confirmed_at IS NOT NULL) RETURNING p.id",[actor]);
      if (provisioned.rowCount !== 1) throw Error('UUID-bound bootstrap failed.');
    }
    const quizIds = new Set(snapshot['public.quiz_editions'].map(e => e.quiz_id));
    await put('public.quizzes',rows('public.quizzes').filter(q => quizIds.has(q.id)));
    for (const group of rows('public.quiz_editions')) {
      if (!(await db.query('SELECT id FROM public.quiz_editions WHERE id=$1',[group.id])).rowCount) await put('public.quiz_editions',[{...group,visibility:'unpublished',active_revision_id:null}]);
    }
    const revisions = snapshot['public.edition_revisions'].slice().sort((a,b) => a.edition_id.localeCompare(b.edition_id) || a.number-b.number);
    const registry = new Map(snapshot['private.revision_storage'].map(r => [r.revision_id,r]));
    const legacy = revisions.filter(r => registry.get(r.id).backend === 'legacy');
    for (const header of legacy) {
      if ((await db.query('SELECT status FROM public.edition_revisions WHERE id=$1',[header.id])).rows[0]?.status === 'published') continue;
      await put('public.edition_revisions',[{...mapped(header),status:'draft',published_at:null}]);
      await put('public.revision_questions',rows('public.revision_questions',header.id));
      await put('public.revision_answer_keys',rows('public.revision_answer_keys',header.id));
      if (header.status === 'published') await transaction(`UPDATE public.edition_revisions SET status='published',published_at=(${literal(header)}->>'published_at')::timestamptz WHERE id='${header.id}';`);
    }
    // Use the last legacy pointer until native revision activations can occur.
    for (const group of rows('public.quiz_editions')) {
      const last = legacy.filter(r => r.edition_id === group.id && r.status === 'published').at(-1);
      if (!last) throw Error('Missing legacy publication boundary.');
      if ((await db.query("SELECT 1 FROM public.quiz_editions e JOIN private.revision_storage s ON s.revision_id=e.active_revision_id WHERE e.id=$1 AND s.backend='versions'",[group.id]).catch(error => {
        if (error.code !== '42P01') throw error;
        return {rowCount:0};
      })).rowCount) continue;
      await transaction(`UPDATE public.quiz_editions SET active_revision_id='${last.id}',visibility='published' WHERE id='${group.id}';`);
    }
    stage(32); cli(['migration','up','--local']);
    const ledgerCount = Number((await db.query('SELECT count(*) n FROM supabase_migrations.schema_migrations')).rows[0].n);
    if (ledgerCount === 32) await transaction(readFileSync('scripts/question-storage/helpers.sql','utf8'));
    else if (ledgerCount !== 40 || !(await db.query("SELECT to_regprocedure('private.qs_bf_owner()') routine")).rows[0].routine) throw Error('Unsupported helper boundary.');
    // Insert paired immutable source versions first, retaining every version UUID.
    const keyMap = new Map(rows('private.question_version_keys').map(k => [k.version_id,k]));
    for (let n=0; n<snapshot['private.question_versions'].length; n+=200) {
      const versions = rows('private.question_versions').slice(n,n+200);
      const existingCount = Number((await db.query('SELECT count(*) n FROM private.question_versions WHERE version_id=ANY($1::uuid[])',[versions.map(v => v.version_id)])).rows[0].n);
      if (existingCount !== versions.length) await transaction(insert('private.question_versions',versions)+insert('private.question_version_keys',versions.map(v => keyMap.get(v.version_id))));
    }
    const tool = await import('../question-storage/tool.ts');
    for (const header of legacy) {
      if ((await db.query('SELECT state FROM private.revision_storage WHERE revision_id=$1',[header.id])).rows[0]?.state === 'ready') continue;
      await tool.copyRevision(db,header.id);
      const generation = registry.get(header.id).generation;
      await db.query('UPDATE private.revision_storage SET generation=greatest(generation,$2) WHERE revision_id=$1',[header.id,generation]);
      await db.query('SELECT private.qs_bf_finish($1,private.qs_bf_digest($1),(SELECT generation FROM private.revision_storage WHERE revision_id=$1))',[header.id]);
    }
    // Independent relational comparison, separate from the writer/attestation
    // functions. Avoid the historical certifier's one-query-per-question scan.
    const comparison = (await db.query(`SELECT count(*) FILTER(WHERE
      q.question_id IS NULL OR k.question_id IS NULL OR m.question_id IS NULL OR v.version_id IS NULL OR vk.version_id IS NULL OR
      ROW(q.revision_id,q.question_id,q.type,q.position::bigint,q.prompt,q.metadata,q.options,k.correct_option_id,k.accepted_answers,k.explanation)
        IS DISTINCT FROM ROW(m.revision_id,m.question_id,m.type,m.position,v.prompt,v.metadata,v.options,vk.correct_option_id,vk.accepted_answers,vk.explanation)
      OR ROW(m.edition_id,m.question_id,m.type) IS DISTINCT FROM ROW(v.edition_id,v.question_id,v.type)
      OR ROW(v.edition_id,v.question_id,v.type) IS DISTINCT FROM ROW(vk.edition_id,vk.question_id,vk.type))::int mismatches,
      count(*)::int questions
      FROM public.revision_questions q FULL JOIN private.revision_question_memberships m USING(revision_id,question_id)
      LEFT JOIN public.revision_answer_keys k ON k.revision_id=q.revision_id AND k.question_id=q.question_id
      LEFT JOIN private.question_versions v USING(version_id) LEFT JOIN private.question_version_keys vk USING(version_id)
      WHERE coalesce(q.revision_id,m.revision_id)=ANY($1::uuid[])`,[legacy.map(r => r.id)])).rows[0];
    if (comparison.mismatches || comparison.questions !== 23936) throw Error('Independent legacy parity failed.');
    const parity = { equivalent:true, questions:comparison.questions, mismatchCount:comparison.mismatches };
    stage(40); cli(['migration','up','--local']);
    // Native snapshots enter as drafts. All existing guards remain enabled.
    for (const header of revisions.filter(r => registry.get(r.id).backend === 'versions')) {
      const id=header.id, sourceRegistry=mapped(registry.get(id));
      if ((await db.query('SELECT status FROM public.edition_revisions WHERE id=$1',[id])).rows[0]?.status === 'published') continue;
      await put('public.edition_revisions',[{...mapped(header),status:'draft',published_at:null}]);
      if (!(await db.query('SELECT revision_id FROM private.revision_storage WHERE revision_id=$1',[id])).rowCount) await put('private.revision_storage',[{...sourceRegistry,state:'copying',generation:0,verified_digest:null,verified_count:null,verified_at:null}]);
      await put('private.revision_filter_definitions',rows('private.revision_filter_definitions',id));
      await put('private.revision_filter_values',rows('private.revision_filter_values',id));
      await put('private.revision_question_memberships',rows('private.revision_question_memberships',id));
      // Retain failed historical certificates before the current certificate seals
      // the generation. Registry generations advance monotonically throughout.
      for (const previous of rows('private.revision_validation',id).filter(r => r.generation < sourceRegistry.generation).sort((a,b) => a.generation-b.generation)) {
        if (previous.status !== 'failed') throw Error('Unsupported historical certification state.');
        await db.query('UPDATE private.revision_storage SET generation=greatest(generation,$2) WHERE revision_id=$1',[id,previous.generation]);
        await put('private.revision_validation',[previous]);
        await put('private.certification_progress',rows('private.certification_progress',id).filter(r => r.generation === previous.generation));
        await put('private.certification_pages',rows('private.certification_pages',id).filter(r => r.generation === previous.generation));
      }
      await db.query('UPDATE private.revision_storage SET generation=greatest(generation,$2) WHERE revision_id=$1',[id,sourceRegistry.generation]);
      for (const table of ['private.draft_copy_jobs','private.revision_summaries','private.revision_inventory','private.revision_slot_counts']) await put(table,rows(table,id));
      const validation = rows('private.revision_validation',id).filter(r => r.generation === sourceRegistry.generation);
      if (validation.length !== 1 || validation[0].status !== 'complete') throw Error('Native current certificate missing.');
      await put('private.revision_validation',validation);
      await put('private.certification_progress',rows('private.certification_progress',id).filter(r => r.generation === sourceRegistry.generation));
      await put('private.certification_pages',rows('private.certification_pages',id).filter(r => r.generation === sourceRegistry.generation));
      await put('private.import_batches',rows('private.import_batches',id));
      await db.query("UPDATE private.revision_storage SET state='ready',verified_digest=$2,verified_count=$3,verified_at=$4 WHERE revision_id=$1",[id,sourceRegistry.verified_digest,sourceRegistry.verified_count,sourceRegistry.verified_at]);
      const receipt = rows('private.publication_receipts',id);
      if (receipt.length !== 1) throw Error('Publication receipt missing.');
      // A source transaction ID cannot authorize a target publication. Bind a new
      // target intent to this real actor and transaction; preserve source in archive.
      await transaction(`INSERT INTO private.publication_receipts SELECT revision_id,generation,rule_version,content_digest,actor_id,expected_pointer,pg_current_xact_id(),published_at FROM jsonb_populate_recordset(NULL::private.publication_receipts,${literal(receipt)});
        UPDATE public.edition_revisions SET status='published',published_at=(${literal(header)}->>'published_at')::timestamptz WHERE id='${id}';
        UPDATE public.quiz_editions SET active_revision_id='${id}',visibility='published' WHERE id='${header.edition_id}';`);
    }
    await put('public.edition_lifecycle_metadata',rows('public.edition_lifecycle_metadata'));
    for (const row of rows('public.category_display_settings')) await db.query('UPDATE public.category_display_settings SET title=$2,description=$3,updated_at=$4 WHERE category_id=$1',[row.category_id,row.title,row.description,row.updated_at]);
    // Independent full-row comparisons. Only mapped actor fields and the target
    // publication transaction IDs differ; no key/explanation/content exclusions.
    const equalTables = ['public.quizzes','public.quiz_editions','public.edition_revisions','public.edition_lifecycle_metadata','public.category_display_settings',
      'public.revision_questions','public.revision_answer_keys','private.question_versions','private.question_version_keys','private.revision_question_memberships',
      'private.revision_filter_definitions','private.revision_filter_values','private.revision_summaries','private.revision_inventory','private.revision_slot_counts','private.draft_copy_jobs',
      'private.revision_validation','private.certification_progress','private.certification_pages','private.import_batches','private.revision_validation_errors'];
    for (const table of equalTables) {
      const expected = rows(table).filter(r => table !== 'public.quizzes' || quizIds.has(r.id));
      const actual = (await db.query(`SELECT to_jsonb(t) row FROM ${table} t`)).rows.map(r => r.row);
      const hashes = list => list.map(r => digest(canonical(r))).sort();
      if (JSON.stringify(hashes(actual)) !== JSON.stringify(hashes(expected))) throw Error(`Exact transferred rows differ: ${table}`);
    }
    const counts = (await db.query(`SELECT (SELECT count(*) FROM public.quiz_editions WHERE visibility='published')::int groups,
      (SELECT count(*) FROM private.revision_question_memberships m JOIN public.quiz_editions e ON e.active_revision_id=m.revision_id)::int questions,
      (SELECT count(DISTINCT m.verb) FROM private.revision_question_memberships m JOIN public.quiz_editions e ON e.active_revision_id=m.revision_id JOIN public.quizzes q ON q.id=e.quiz_id WHERE q.primary_category='conjugation')::int verbs,
      (SELECT count(*) FROM public.edition_revisions)::int revisions,
      (SELECT count(*) FROM public.edition_revisions WHERE status='published')::int published_revisions,
      (SELECT count(*) FROM private.revision_question_memberships)::int memberships,
      (SELECT count(*) FROM public.attempts)::int attempts,
      (SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated AND connamespace IN ('public'::regnamespace,'private'::regnamespace))::int invalid_fks`)).rows[0];
    if (counts.groups !== 5 || counts.questions !== 17186 || counts.verbs !== 237 || counts.revisions !== 25 || counts.published_revisions !== 24 || counts.memberships !== 76312 || counts.attempts || counts.invalid_fks) throw Error('Content count/integrity mismatch.');
    const certificates = (await db.query(`SELECT count(*)::int n FROM private.revision_storage s
      JOIN private.revision_validation v USING(revision_id,generation)
      JOIN private.revision_summaries m USING(revision_id,generation,rule_version)
      JOIN private.certification_progress p USING(revision_id,generation,rule_version)
      JOIN private.publication_receipts r USING(revision_id,generation,rule_version)
      JOIN public.profiles a ON a.id=p.actor_id JOIN auth.users u ON u.id=a.id
      WHERE s.backend='versions' AND s.state='ready' AND v.status='complete' AND m.complete
        AND v.checked_count=m.question_count AND s.verified_count=m.question_count
        AND s.verified_digest=m.content_digest AND m.content_digest=v.rolling_digest AND r.content_digest=m.content_digest
        AND p.phase='complete' AND p.header=private.qs_cert_header(s.revision_id)
        AND a.role='admin' AND a.approval_status='approved' AND u.email_confirmed_at IS NOT NULL`)).rows[0].n;
    if (certificates !== 5) throw Error('Native certificate or audit references differ.');
    let keyDenials=0;
    for (const role of ['anon','authenticated','service_role']) {
      await db.query('BEGIN');
      try {
        await db.query(`SET LOCAL ROLE ${role}`);
        try { await db.query('SELECT * FROM private.question_version_keys LIMIT 1'); }
        catch(error) { if (error.code !== '42501') throw error; keyDenials++; }
      } finally { await db.query('ROLLBACK'); }
    }
    if (keyDenials !== 3) throw Error('Protected native keys became directly readable.');
    await db.query('SELECT private.qs_transition_history_references()');
    writeFileSync(resolve(workdir,'actor-map.json'),JSON.stringify({targetActor:actor,map:[...auditMap],scope:'disposable only; real staging administrator must be separately identified and verified'}),{mode:0o600});
    return { ...counts, exactTables:equalTables.length, certificates, keyDenials, actorsMapped:auditMap.size, legacyParity:parity.equivalent, historyTransition:'passed', omitted:'LOCAL Auth/profiles/attempts; source actor and publication transaction IDs retained in protected source snapshot' };
  } finally { await db.end(); }
}

export const rehearseContent = options => transferContent({...options,verifiedAdminId:null,verifiedAdminEmail:null});

// No ambient target discovery or LOCAL fallback. The approved executor supplies
// the protected operator connection and exact verified UUID/email after approval.
export const applyStagingContent = options => transferContent({...options,project:'yphlaxjfmxznplaagmxf'});
