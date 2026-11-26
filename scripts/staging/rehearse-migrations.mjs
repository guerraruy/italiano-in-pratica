// Seed-free, disposable rehearsal. Never links a project or opens LOCAL/hosted DBs.
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

const root = process.cwd();
if (process.argv.slice(2).some(arg => !['--content','--schema-recovery'].includes(arg)) || process.argv.length > 3) throw Error('Use rehearse-migrations.mjs [--content|--schema-recovery].');
const contentMode = process.argv[2] === '--content';
const schemaRecovery = process.argv[2] === '--schema-recovery';
const manifest = JSON.parse(readFileSync('docs/evidence/release-content-2026-11-25.json', 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const names = readdirSync('supabase/migrations').sort();
if (names.length !== 40 || JSON.stringify(names.map(n => `supabase/migrations/${n}`)) !== JSON.stringify(manifest.migrations.map(f => f.path))) throw Error('Migration inventory drift.');
for (const file of manifest.migrations) {
  if (sha(readFileSync(file.path)) !== file.sha256 || sha(readFileSync(resolve('.vercel/staging-migration', file.path))) !== file.sha256) throw Error('Migration bytes drift.');
}
const project = `iip-staging-rehearsal-${randomBytes(6).toString('hex')}`;
const workdir = mkdtempSync(resolve(tmpdir(), 'iip-staging-rehearsal-'));
const dockerPath = spawnSync('which', ['docker'], { encoding: 'utf8' }).stdout.trim();
function run(exe, args, options = {}) {
  const result = spawnSync(exe, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options });
  if (result.status !== 0) {
    writeFileSync(resolve(workdir, 'failure.log'), `${result.stdout ?? ''}\n${result.stderr ?? ''}`, { mode: 0o600 });
    throw Error(`Rehearsal command failed (${exe}, ${args[0]}). Private diagnostics: ${workdir}/failure.log`);
  }
  return result.stdout;
}
const docker = args => run(dockerPath, args);
const network = 'italiano-in-pratica-local';
const [bridge] = JSON.parse(docker(['network', 'inspect', network]));
if (bridge.Driver !== 'bridge' || bridge.EnableIPv6 || bridge.Options?.['com.docker.network.bridge.host_binding_ipv4'] !== '127.0.0.1') throw Error('Unsafe bridge.');
if (docker(['ps', '-aq', '--filter', `label=com.supabase.cli.project=${project}`]).trim()) throw Error('Disposable project collision.');
cpSync('supabase', resolve(workdir, 'supabase'), { recursive: true, filter: path => !path.includes('/.temp') && !path.endsWith('/seed.sql') });
let config = readFileSync('supabase/config.toml', 'utf8');
config = config.replace('project_id = "italiano-in-pratica"', `project_id = "${project}"`)
  .replaceAll('5532', '5542').replace('enabled = true\nsql_paths = ["./seed.sql"]', 'enabled = false\nsql_paths = []');
if (!config.includes('[db.seed]\nenabled = false\nsql_paths = []')) throw Error('Seed must be disabled.');
writeFileSync(resolve(workdir, 'supabase/config.toml'), config, { mode: 0o600 });
const stage = count => {
  for (const name of names.slice(0,count)) cpSync(resolve(root,'supabase/migrations',name),resolve(workdir,'supabase/migrations',name));
};
let source;
let content;
if (contentMode || schemaRecovery) {
  const { unlinkSync } = await import('node:fs');
  for (const name of names.slice(contentMode?28:32)) unlinkSync(resolve(workdir,'supabase/migrations',name));
  if(contentMode) source = (await import('./content-transfer.mjs')).captureContent(workdir);
}
const env = { ...process.env, IIP_REAL_DOCKER: dockerPath, PATH: `${resolve(root, 'scripts/local-docker')}:${process.env.PATH}` };
const cli = args => run(resolve(root, 'node_modules/.bin/supabase'), [...args, '--workdir', workdir], { env });
const container = `supabase_db_${project}`;
let started = false;
try {
  console.log(`Seed-disabled rehearsal ${project}; private workspace ${workdir}`);
  started = true;
  cli(['start', '--network-id', network]);
  const [instance] = JSON.parse(docker(['inspect', container]));
  const bindings = instance.NetworkSettings.Ports['5432/tcp'];
  if (instance.Config.Labels['com.supabase.cli.project'] !== project || JSON.stringify(bindings) !== JSON.stringify([{ HostIp: '127.0.0.1', HostPort: '55422' }])) throw Error('Disposable binding mismatch.');
  if(schemaRecovery) {
    run(dockerPath,['exec','-i',container,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:'BEGIN;'+readFileSync('scripts/question-storage/helpers.sql','utf8')+'COMMIT;'});
    stage(40);cli(['migration','up','--local']);
    docker(['exec',container,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-c','SELECT private.qs_transition_history_references();']);
  }
  if (contentMode) {
    const status = JSON.parse(cli(['status','--output','json']));
    content = await (await import('./content-transfer.mjs')).rehearseContent({ snapshot:source.snapshot, status, project, workdir, stage, cli });
    console.log(JSON.stringify({content}));
  }
  const sql = (database, text) => docker(['exec', container, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database, '-c', text]).trim();
  const inventory = database => JSON.parse(sql(database, `BEGIN READ ONLY; SELECT json_build_object(
    'migrations',(SELECT json_agg(version ORDER BY version) FROM supabase_migrations.schema_migrations),
    'users',(SELECT count(*) FROM auth.users),'profiles',(SELECT count(*) FROM public.profiles),
    'groups',(SELECT count(*) FROM public.quiz_editions),'attempts',(SELECT count(*) FROM public.attempts),
    'nativeGate',(SELECT enabled FROM private.admin_transport_gate WHERE singleton),
    'invalidFks',(SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated AND connamespace IN ('public'::regnamespace,'private'::regnamespace)),
    'anonKeys',has_table_privilege('anon','private.question_version_keys','select'),
    'authenticatedKeys',has_table_privilege('authenticated','private.question_version_keys','select'),
    'serviceKeys',has_table_privilege('service_role','private.question_version_keys','select')); COMMIT;`));
  const initial = inventory('postgres');
  if (JSON.stringify(initial.migrations) !== JSON.stringify(names.map(n => n.slice(0, 14))) || initial.users !== (contentMode?1:0) || initial.profiles !== (contentMode?1:0) || initial.groups !== (contentMode?5:0) || initial.attempts || initial.nativeGate || initial.invalidFks || initial.anonKeys || initial.authenticatedKeys || initial.serviceKeys) throw Error('Unexpected replay inventory/security.');
  let contentRepeat;
  if (contentMode) {
    const fingerprint = () => sql('postgres', `BEGIN READ ONLY; SELECT md5(string_agg(row_data,E'\\n' ORDER BY row_data COLLATE "C")) FROM (
      ${Object.keys(source.snapshot).filter(t => t !== 'historyCounts').concat('public.profiles').map(t => `SELECT '${t}:'||to_jsonb(t)::text row_data FROM ${t} t`).join(' UNION ALL ')}
      ) rows; COMMIT;`);
    const before = fingerprint();
    const status = JSON.parse(cli(['status','--output','json']));
    contentRepeat = await (await import('./content-transfer.mjs')).rehearseContent({ snapshot:source.snapshot, status, project, workdir, stage, cli });
    if (before !== fingerprint()) throw Error('Repeated content transfer altered target rows.');
    writeFileSync(resolve(workdir,'content-phase-report.json'),JSON.stringify({observedAt:new Date().toISOString(),project,content,contentRepeat,repeat:'all target content/profile rows unchanged'},null,2),{mode:0o600});
    console.log('Repeated content transfer: all target content/profile rows unchanged.');
  }
  // A second migration-up must be a no-op, with the original ledger untouched.
  const ledgerHash = database => sql(database, "SELECT md5(string_agg(row_to_json(m)::text,E'\\n' ORDER BY version)) FROM supabase_migrations.schema_migrations m");
  const before = ledgerHash('postgres');
  cli(['migration', 'up', '--local']);
  if (before !== ledgerHash('postgres')) throw Error('Replay altered migration ledger.');
  // Existing PostgreSQL logical recovery, on a new database in this disposable cluster.
  docker(['exec', container, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '-Fc', '-f', '/tmp/iip-recovery.dump']);
  sql('postgres', 'CREATE DATABASE iip_recovery TEMPLATE template0');
  // Cluster bootstrap superuser is required to restore managed-schema ownership.
  // It is used only inside this newly owned disposable container, never hosting.
  docker(['exec', container, 'pg_restore', '-U', 'supabase_admin', '-d', 'iip_recovery', '--single-transaction', '--exit-on-error', '/tmp/iip-recovery.dump']);
  const recovered = inventory('iip_recovery');
  if (JSON.stringify(initial) !== JSON.stringify(recovered) || before !== ledgerHash('iip_recovery')) throw Error('Recovery inventory or authentic ledger differs.');
  const schemaDigest = database => {
    const nested='(((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)) AND (display_name = btrim(display_name)))';
    const flat='((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200) AND (display_name = btrim(display_name)))';
    const dump=docker(['exec',container,'pg_dump','-U','postgres','-d',database,'--schema-only','--schema=public','--schema=private','--schema=supabase_migrations'])
      .split('\n').filter(line => !line.startsWith('\\restrict ') && !line.startsWith('\\unrestrict ')).map(line=>{
        // PostgreSQL reparses this one historical CHECK's nested AND as a flat
        // associative AND on restore. Normalize only these two reviewed forms;
        // all other definitions, ACLs, policies and constraints remain byte-exact.
        if(line.includes('CONSTRAINT quiz_editions_display_name_check CHECK')) {
          if(!line.includes(nested) && !line.includes(flat)) throw Error('Unreviewed display-name constraint.');
          return line.replace(nested,flat);
        }
        return line;
      }).join('\n');
    writeFileSync(resolve(workdir,`schema-${database}.sql`),dump,{mode:0o600});
    return createHash('sha256').update(dump).digest('hex');
  };
  if (schemaDigest('postgres') !== schemaDigest('iip_recovery')) throw Error('Recovered application schema/ACL differs.');
  const checkValues=[null,'',' ','a',' a','a ','a'.repeat(200),'a'.repeat(201),'Italiano in Pratica',"L'italiano"];
  const checkConstraint=database=>{
    const expression=sql(database,"SELECT pg_get_expr(conbin,conrelid) FROM pg_constraint WHERE conrelid='public.quiz_editions'::regclass AND conname='quiz_editions_display_name_check'");
    return JSON.parse(sql(database,`SELECT json_agg((${expression}) ORDER BY n) FROM (VALUES ${checkValues.map((value,n)=>`(${n},${value===null?'NULL':"'"+value.replaceAll("'","''")+"'"}::text)`).join(',')}) checks(n,display_name)`));
  };
  const expectedChecks=[true,false,false,true,false,false,true,false,true,true];
  if(JSON.stringify(checkConstraint('postgres'))!==JSON.stringify(expectedChecks) || JSON.stringify(checkConstraint('iip_recovery'))!==JSON.stringify(expectedChecks)) throw Error('Recovered display-name constraint behavior differs.');
  const dataDigest = database => sql(database, `BEGIN READ ONLY; SELECT md5(string_agg(row_data,E'\\n' ORDER BY row_data COLLATE "C")) FROM (
    ${['public.quizzes','public.quiz_editions','public.edition_revisions','public.revision_questions','public.revision_answer_keys','private.question_versions','private.question_version_keys','private.revision_question_memberships','private.revision_storage','private.revision_validation','private.publication_receipts'].map(t => `SELECT '${t}:'||to_jsonb(t)::text row_data FROM ${t} t`).join(' UNION ALL ')}
    ) rows; COMMIT;`);
  if (dataDigest('postgres') !== dataDigest('iip_recovery')) throw Error('Recovered content/certificates/keys differ.');
  const report = { observedAt: new Date().toISOString(), project, migrations: manifest.migrations, replay: initial, content, contentRepeat, repeatMigration: 'unchanged ledger', recovery: 'independent database restore passed', scope: contentMode ? 'disposable content transfer; not hosted recovery' : 'empty seed-disabled disposable schema only; not content transfer or hosted recovery' };
  writeFileSync(resolve(workdir, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ migrations: initial.migrations.length, seedUsers: initial.users, seedGroups: initial.groups, nativeGate: initial.nativeGate, invalidFks: initial.invalidFks, repeat: 'passed', recovery: 'passed', report: resolve(workdir, 'report.json') }));
} catch (error) {
  writeFileSync(resolve(workdir,'private-error.json'),JSON.stringify({message:error.message,stack:error.stack,code:error.code,detail:error.detail,where:error.where}),{mode:0o600});
  throw Error(`Rehearsal stopped; private diagnostics: ${workdir}/private-error.json`);
} finally {
  if (started) {
    cli(['stop', '--no-backup']);
    if (docker(['ps', '-aq', '--filter', `label=com.supabase.cli.project=${project}`]).trim() || docker(['volume', 'ls', '-q']).split(/\s+/).some(name => name.endsWith(`_${project}`))) throw Error('Disposable cleanup incomplete.');
    console.log('Disposable containers/volumes removed; LOCAL untouched.');
  }
}
