// Operator-only staged executor. No default writes and no ambient project lookup.
// Approval is recorded only after the owner approves this exact package in chat.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyStagingContent } from './content-transfer.mjs';

const root=process.cwd(), ref='yphlaxjfmxznplaagmxf';
const packetDir=resolve('.vercel/staging-migration'), workdir=resolve('.vercel/staging-execution');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const action=process.argv[2];
let privateLog;
try {
  if (!['prefix','content','activate-sql'].includes(action) || process.argv.length!==3) throw Error('Use execute.mjs prefix|content|activate-sql.');
  const approval=JSON.parse(readFileSync(resolve(packetDir,'target.json'),'utf8'));
  if (approval.projectRef!==ref || approval.region!=='eu-west-1' || approval.databaseWritesAuthorized!==true || !approval.ownerWriteApproval) throw Error('Explicit owner write approval is absent. No hosted write attempted.');
  const required=['migrate-40-phased','exact-id-content-transfer','history-reference-transition','native-sql-activation'];
  if (JSON.stringify(approval.operations)!==JSON.stringify(required)) throw Error('Unreviewed operation scope.');
  for (const file of [...approval.migrations,...approval.adapterFiles]) {
    if (sha(readFileSync(file.path))!==file.sha256) throw Error('Approved package drift.');
  }
  const names=readdirSync('supabase/migrations').sort();
  if (names.length!==40 || JSON.stringify(names.map(n=>`supabase/migrations/${n}`))!==JSON.stringify(approval.migrations.map(f=>f.path))) throw Error('Migration inventory drift.');
  const checkLink=directory=>{
    if(readFileSync(resolve(directory,'supabase/.temp/project-ref'),'utf8').trim()!==ref) throw Error('Linked ref mismatch.');
    const bytes=readFileSync(resolve(directory,'supabase/.temp/pooler-url'));
    const endpoint=new URL(bytes.toString().trim());
    if(sha(bytes)!==approval.poolerUrlSha256 || endpoint.hostname!=='aws-1-eu-west-1.pooler.supabase.com' ||
      !endpoint.username.endsWith('.'+ref) || endpoint.pathname!=='/postgres' || endpoint.password) throw Error('Linked database route drift.');
  };
  checkLink(packetDir);
  if (!existsSync(workdir)) {
    mkdirSync(resolve(workdir,'supabase/migrations'),{recursive:true,mode:0o700});
    cpSync(resolve(packetDir,'supabase/config.toml'),resolve(workdir,'supabase/config.toml'));
    cpSync(resolve(packetDir,'supabase/.temp'),resolve(workdir,'supabase/.temp'),{recursive:true});
  }
  checkLink(workdir);
  if(!readFileSync(resolve(workdir,'supabase/config.toml'),'utf8').includes('[db.seed]\nenabled = false\nsql_paths = []')) throw Error('Unsafe execution workdir.');
  privateLog=resolve(workdir,'private-execution.log');
  const run=args=>{
    checkLink(workdir);
    const result=spawnSync(resolve(root,'node_modules/.bin/supabase'),[...args,'--workdir',workdir],{encoding:'utf8',maxBuffer:16*1024*1024});
    if(result.status!==0) {
      writeFileSync(privateLog,`${result.stdout}\n${result.stderr}`,{mode:0o600});
      throw Error('Supabase operation stopped. Inspect protected execution diagnostics; do not reset/repair.');
    }
    return result.stdout;
  };
  const query=sql=>{
    const file=resolve(workdir,'operator-query.sql');
    writeFileSync(file,sql,{mode:0o600});
    return JSON.parse(run(['db','query','--linked','--file',file,'--output','json'])).rows;
  };
  const stage=count=>{
    for(const name of names.slice(0,count)) cpSync(resolve(root,'supabase/migrations',name),resolve(workdir,'supabase/migrations',name));
    for(const name of readdirSync(resolve(workdir,'supabase/migrations'))) {
      if(!names.includes(name) || sha(readFileSync(resolve(workdir,'supabase/migrations',name)))!==approval.migrations.find(f=>f.path.endsWith('/'+name)).sha256) throw Error('Unreviewed staged migration.');
    }
  };
  const migrate=()=>run(['db','push','--linked','--yes']);
  if(action==='prefix') {
    const [empty]=query("BEGIN READ ONLY; SELECT (SELECT count(*) FROM auth.users) auth_users,(SELECT count(*) FROM pg_tables WHERE schemaname='public') public_tables,to_regclass('supabase_migrations.schema_migrations') ledger; COMMIT;");
    if(Number(empty.auth_users)||Number(empty.public_tables)||empty.ledger) throw Error('Target no longer empty. Stop and inspect; no prefix push attempted.');
    stage(28);migrate();
    console.log('First 28 approved migrations applied. Await real Auth verification and UUID-bound provisioning; no content transferred.');
  } else if(action==='content') {
    if(!approval.verifiedAdminId || !approval.verifiedAdminEmail || !approval.sourceSnapshot || !approval.sourceSnapshotSha256 || !process.env.IIP_STAGING_OPERATOR_URL) throw Error('Verified real administrator, protected source snapshot and operator connection are required.');
    if((statSync(approval.sourceSnapshot).mode&0o077)!==0) throw Error('Source snapshot must be private.');
    const bytes=readFileSync(approval.sourceSnapshot);
    if(sha(bytes)!==approval.sourceSnapshotSha256) throw Error('Source snapshot drift.');
    const ledger=query('BEGIN READ ONLY; SELECT version FROM supabase_migrations.schema_migrations ORDER BY version; COMMIT;');
    if(ledger.length<28 || ledger.length>40 || ledger.some((r,i)=>r.version!==names[i].slice(0,14))) throw Error('Unexpected target ledger boundary.');
    const [fence]=query("BEGIN READ ONLY; SELECT (SELECT count(*) FROM auth.users) auth_users,(SELECT count(*) FROM public.profiles) profiles,(SELECT count(*) FROM public.attempts) attempts,(SELECT count(*) FROM public.attempt_answers) answers; COMMIT;");
    if(Number(fence.auth_users)!==1 || Number(fence.profiles)!==1 || Number(fence.attempts) || Number(fence.answers)) throw Error('Unexpected accounts/history or writer activity. Preserve them and stop.');
    const checkpoint=resolve(workdir,'target-before-content.json');
    if(!existsSync(checkpoint)) {
      const baseline=query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT jsonb_build_object('ledger',(SELECT jsonb_agg(to_jsonb(m) ORDER BY version) FROM supabase_migrations.schema_migrations m),'profiles',(SELECT jsonb_agg(to_jsonb(p)) FROM public.profiles p)) baseline; COMMIT;");
      writeFileSync(checkpoint,JSON.stringify({projectRef:ref,observedAt:new Date().toISOString(),baseline},null,2),{mode:0o600,flag:'wx'});
    }
    const content=await applyStagingContent({snapshot:JSON.parse(bytes),status:{DB_URL:process.env.IIP_STAGING_OPERATOR_URL},workdir,
      verifiedAdminId:approval.verifiedAdminId,verifiedAdminEmail:approval.verifiedAdminEmail,stage,cli:migrate});
    writeFileSync(resolve(workdir,'content-receipt.json'),JSON.stringify({projectRef:ref,sourceSnapshotSha256:approval.sourceSnapshotSha256,observedAt:new Date().toISOString(),content},null,2),{mode:0o600});
    console.log(JSON.stringify({projectRef:ref,content,nativeGate:'still closed pending activation check'}));
  } else {
    const receipt=JSON.parse(readFileSync(resolve(workdir,'content-receipt.json'),'utf8'));
    if(receipt.projectRef!==ref || receipt.sourceSnapshotSha256!==approval.sourceSnapshotSha256) throw Error('Missing bound transfer receipt.');
    query(`BEGIN; SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='5s';
      DO $$ BEGIN
        IF (SELECT count(*) FROM supabase_migrations.schema_migrations)<>40 OR
           (SELECT count(*) FROM public.quiz_editions WHERE visibility='published')<>5 OR
           (SELECT count(*) FROM private.revision_question_memberships m JOIN public.quiz_editions e ON e.active_revision_id=m.revision_id)<>17186 OR
           (SELECT count(*) FROM private.revision_storage WHERE state='ready')<>25 OR
           EXISTS(SELECT 1 FROM pg_constraint WHERE contype='f' AND NOT convalidated AND connamespace IN ('public'::regnamespace,'private'::regnamespace)) OR
           NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.attempt_answers'::regclass AND conname='attempt_answers_membership_fk' AND convalidated) OR
           EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.attempt_answers'::regclass AND contype='f' AND confrelid='public.revision_questions'::regclass)
        THEN RAISE EXCEPTION 'Attivazione bloccata: verifica integrità non superata.'; END IF;
      END $$;
      UPDATE private.admin_transport_gate SET enabled=true WHERE singleton;
      NOTIFY pgrst,'reload schema'; SELECT enabled FROM private.admin_transport_gate WHERE singleton; COMMIT;`);
    console.log('SQL native gate activated. Set only the approved Vercel Preview native flag; no deployment.');
  }
} catch(error) {
  if(privateLog) writeFileSync(resolve(workdir,'private-operator-error.json'),JSON.stringify({message:error.message,code:error.code,detail:error.detail,where:error.where}),{mode:0o600});
  console.error(privateLog ? 'Staging operation stopped. Inspect .vercel/staging-execution private diagnostics; preserve target state.' : error.message);
  process.exitCode=1;
}
