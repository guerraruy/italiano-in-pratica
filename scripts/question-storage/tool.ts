/** Disposable-only owner tool. No application import; no dotenv or ambient DB URL. */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Client } from 'pg';

type Row = Record<string, unknown>;
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort((a,b) => Buffer.compare(Buffer.from(a),Buffer.from(b)))
    .map(key => `${JSON.stringify(key)}:${canonical((value as Row)[key])}`).join(',')}}`;
}
export function hash(value: unknown) { return createHash('sha256').update(canonical(value),'utf8').digest('hex'); }
export function requireEndpoint(url: string, project: string) {
  const u = new URL(url);
  if (u.protocol !== 'postgresql:' || u.hostname !== '127.0.0.1' || u.port !== '55422' || u.username !== 'postgres' ||
    u.pathname !== '/postgres' || u.search || u.hash || !/^iip-tests-[a-f0-9]{12}$/.test(project)) throw new Error('Ambiente monouso richiesto.');
}
export async function openDisposable(url: string, project: string) {
  requireEndpoint(url,project);
  // Bind the endpoint to a fresh runner-owned Docker project before connecting.
  const ids = execFileSync('docker',['ps','-q','--filter','publish=55422'],{encoding:'utf8'}).trim().split(/\s+/).filter(Boolean);
  if (ids.length !== 1) throw new Error('Progetto monouso non verificato.');
  const [container] = JSON.parse(execFileSync('docker',['inspect',ids[0]],{encoding:'utf8'}));
  if (container.Config.Labels['com.supabase.cli.project'] !== project ||
    JSON.stringify(container.NetworkSettings.Ports['5432/tcp']) !== JSON.stringify([{HostIp:'127.0.0.1',HostPort:'55422'}])) throw new Error('Progetto monouso non verificato.');
  const db = new pg.Client({connectionString:url,ssl:false,connectionTimeoutMillis:5000});
  await db.connect();
  try {
    if ((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows[0]?.slug !== 'ripasso-sintetico' ||
      !(await db.query("select session_user=pg_get_userbyid(relowner) allowed from pg_class where oid='private.revision_storage'::regclass")).rows[0]?.allowed) throw new Error('Proprietario e dati sintetici richiesti.');
    await db.query("set statement_timeout='60s'"); await db.query("set lock_timeout='5s'");
    return db;
  } catch (error) { await db.end(); throw error; }
}
export async function install(db: Client) {
  await db.query('begin');
  try { await db.query(readFileSync(new URL('./helpers.sql',import.meta.url),'utf8')); await db.query('commit'); }
  catch (error) { await db.query('rollback'); throw error; }
}
export async function copyBatch(db: Client, revision: string, digest: Buffer, rows=500, bytes=524288) {
  const generation=(await db.query('select generation::text from private.revision_storage where revision_id=$1',[revision])).rows[0]?.generation??'0';
  return (await db.query('select private.qs_bf_page($1,$2,$3,$4,$5) result',[revision,digest,generation,rows,bytes])).rows[0].result as {processed:number; afterPosition:string|null; complete:boolean};
}
export async function copyRevision(db: Client, revision: string, rows=500) {
  const digest = (await db.query('select private.qs_bf_digest($1) digest',[revision])).rows[0].digest as Buffer;
  let batch;
  do { batch = await copyBatch(db,revision,digest,rows); } while (!batch.complete);
  return batch;
}
/** Preservation baseline for operator runs; catalog-selected identifiers only, private digests. */
export async function captureLegacy(db:Client) {
  const excluded=['question_versions','question_version_keys','revision_storage','revision_question_memberships','revision_filter_definitions','revision_filter_values','revision_summaries','revision_inventory','revision_slot_counts','import_batches','revision_validation','revision_validation_errors'];
  const quote=(name:string)=>'"'+name.replaceAll('"','""')+'"';
  await db.query('begin isolation level repeatable read read only');
  try {
    const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') and not (schemaname='private' and tablename=any($1)) order by 1,2",[excluded])).rows;
    const data=[];
    for(const table of tables) {
      const digest=createHash('sha256');let count=BigInt(0);
      await db.query(`declare sqs03_baseline no scroll cursor for select to_jsonb(t)::text row from ${quote(table.schemaname)}.${quote(table.tablename)} t order by to_jsonb(t)::text collate "C"`);
      for(;;) {
        const rows=(await db.query('fetch 1 from sqs03_baseline')).rows;if(!rows.length) break;
        digest.update(rows[0].row).update('\n');count++;
      }
      await db.query('close sqs03_baseline');
      data.push({...table,count:count.toString(),digest:digest.digest('hex')});
    }
    const security=(await db.query(`select jsonb_build_object('relations',
      (select jsonb_agg(jsonb_build_array(c.oid,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity) order by c.oid)
        from pg_class c where c.relnamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace)),
      'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p where schemaname in ('public','private','auth')),
      'functions',(select jsonb_agg(jsonb_build_array(p.oid,case when p.prokind<>'a' then pg_get_functiondef(p.oid) end,to_jsonb(p)) order by p.oid) from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace)),
      'aggregates',(select jsonb_agg(to_jsonb(a) order by a.aggfnoid::oid) from pg_aggregate a join pg_proc p on p.oid=a.aggfnoid where p.pronamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace)),
      'triggers',(select jsonb_agg(jsonb_build_array(t.oid,t.tgenabled,pg_get_triggerdef(t.oid)) order by t.oid) from pg_trigger t where not t.tgisinternal),
      'constraints',(select jsonb_agg(jsonb_build_array(c.oid,pg_get_constraintdef(c.oid),c.convalidated) order by c.oid) from pg_constraint c where c.connamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace))) snapshot`)).rows[0].snapshot;
    await db.query('commit');return {data,securityDigest:hash(security)};
  } catch(error) {await db.query('rollback');throw error;}
}
export type Report = {environment?:{project:string;database:string};scope:{kind:'all'}|{kind:'revision';revision:string};format:string; formatVersion:number; complete:boolean; equivalent:boolean; revisions:number; questions:number;
  mismatchCount:number; differences:Array<{revision:string; question?:string; path:string; code:string}>;
  preservation?: {equivalent:boolean;tables:number;beforeDigest:string;afterDigest:string};
  evidence:Array<{revision:string; generation:string; sourceDigest:string}>};
const comparable = (q: Row,k: Row) => ({id:q.question_id,type:q.type,prompt:q.prompt,metadata:q.metadata,options:q.options,
  keyId:k.question_id,keyType:k.type,correctOptionId:k.correct_option_id,acceptedAnswers:k.accepted_answers,explanation:k.explanation});
function document(q: Row,k: Row) {
  return {id:q.question_id,type:q.type,prompt:q.prompt,metadata:q.metadata,
    ...(q.options===null?{}:{options:q.options}),...(k.correct_option_id===null?{}:{correctOptionId:k.correct_option_id}),
    ...(k.accepted_answers===null?{}:{acceptedAnswers:k.accepted_answers}),...(k.explanation===null?{}:{explanation:k.explanation})};
}
/** Independent source/target reads. Does NOT call writer/SQL reconstruction/parity functions. */
export async function certify(db: Client, onlyRevision?: string): Promise<Report> {
  const report: Report={scope:onlyRevision?{kind:'revision',revision:onlyRevision}:{kind:'all'},format:'italiano-in-pratica/question-storage-parity',formatVersion:1,complete:false,equivalent:false,
    revisions:0,questions:0,mismatchCount:0,differences:[],evidence:[]};
  const difference=(revision:string,path:string,code:string,question?:string)=>{
    report.mismatchCount++; if(report.differences.length<100) report.differences.push({revision,path,code,...(question?{question}:{})});
  };
  await db.query('begin isolation level repeatable read read only');
  try {
    const revisions=(await db.query(`select r.id,r.edition_id,r.filters,to_jsonb(r) header,to_jsonb(e) edition,to_jsonb(q) quiz,
      s.backend,s.generation::text,s.source_digest,s.copy_after_position::text
      from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
      left join private.revision_storage s on s.revision_id=r.id where ($1::uuid is null or r.id=$1) order by r.id`,[onlyRevision??null])).rows;
    if(!revisions.length) difference(onlyRevision??'','scope','missing-source');
    for(const r of revisions) {
      report.revisions++;
      if(r.backend!=='legacy' || !r.source_digest) difference(r.id,'registry','missing-or-wrong-backend');
      // Independent rolling source fingerprint over raw original rows and provenance.
      let digest=Buffer.from(hash([r.header,r.edition,r.quiz]),'hex');
      let after: string|null=null;
      for (;;) {
        const source: Array<{q:Row;k:Row|null}>=(await db.query(`select to_jsonb(q) q,to_jsonb(k) k from public.revision_questions q
          left join public.revision_answer_keys k using(revision_id,question_id,type)
          where q.revision_id=$1 and ($2::bigint is null or q.position>$2) order by q.position limit 1`,[r.id,after])).rows;
        if(!source.length) break;
        for(const row of source) {
          digest=createHash('sha256').update(digest).update(canonical([row.q,row.k])).digest();
          after=String(row.q.position);
        }
      }
      if(!r.source_digest || !digest.equals(r.source_digest)) difference(r.id,'sourceDigest','source-drift');
      let cursor: string|null=null;
      for (;;) {
        const page: Array<{question_id:string;q:Row|null;k:Row|null;m:Row|null;v:Row|null;vk:Row|null;source_position:string|null}>=(await db.query(`with ids as (
          select question_id from public.revision_questions where revision_id=$1 union
          select question_id from private.revision_question_memberships where revision_id=$1 union
          select question_id from public.revision_answer_keys where revision_id=$1)
          select ids.question_id,to_jsonb(q) q,to_jsonb(k) k,to_jsonb(v) v,to_jsonb(vk) vk,
            to_jsonb(m)||jsonb_build_object('position',m.position::text) m,q.position::text source_position
          from ids left join public.revision_questions q on q.revision_id=$1 and q.question_id=ids.question_id
          left join public.revision_answer_keys k on k.revision_id=$1 and k.question_id=ids.question_id
          left join private.revision_question_memberships m on m.revision_id=$1 and m.question_id=ids.question_id
          left join private.question_versions v using(version_id)
          left join private.question_version_keys vk using(version_id)
          where ($2::text is null or ids.question_id collate "C">$2 collate "C") order by ids.question_id collate "C" limit 1`,[r.id,cursor])).rows;
        if(!page.length) break;
        for(const x of page) {
          cursor=x.question_id;
          if(!x.q || !x.k || !x.m || !x.v || !x.vk) {difference(r.id,'question','missing-or-extra',x.question_id); continue;}
          report.questions++;
          const a=comparable(x.q,x.k), b=comparable(x.v,x.vk);
          for(const key of Object.keys(a)) if(canonical(a[key as keyof typeof a])!==canonical(b[key as keyof typeof b])) difference(r.id,key,'content-differs',x.question_id);
          if(x.source_position!==x.m.position) difference(r.id,'position','order-differs',x.question_id);
          if(x.m.edition_id!==r.edition_id || x.v.edition_id!==r.edition_id || x.vk.edition_id!==r.edition_id ||
            x.m.type!==x.q.type || x.m.question_id!==x.v.question_id) difference(r.id,'identity','membership-differs',x.question_id);
          for(const [column,key] of [['category','category'],['verb','verb'],['tense','tense'],['polarity','polarity'],['person','person'],['pronoun_variant','pronounVariant'],['subtopic','subtopic']])
            if(x.m[column] !== ((x.v.metadata as Row)[key]??null)) difference(r.id,column,'dimension-differs',x.question_id);
          if(x.v.hash_version!==1 || x.v.content_hash!=='\\x'+hash(document(x.v,x.vk))) difference(r.id,'contentHash','hash-differs',x.question_id);
        }
      }
      const definitions=(await db.query('select * from private.revision_filter_definitions where revision_id=$1 order by position',[r.id])).rows;
      const filters=[];
      for(const [definitionIndex,d] of definitions.entries()) {
        if(d.position!==String(definitionIndex)) difference(r.id,'filters.position','order-differs');
        const values=(await db.query('select * from private.revision_filter_values where revision_id=$1 and filter_key=$2 order by position',[r.id,d.filter_key])).rows;
        for(const [index,v] of values.entries()) {
          if(v.position!==String(index)) difference(r.id,'filters.values.position','order-differs');
          if(!v.value_hash.equals(createHash('sha256').update(v.value).digest())) difference(r.id,'filters.valueHash','hash-differs');
        }
        filters.push({key:d.filter_key,label:d.label,values:values.map(v=>v.value),...(d.labels_present?{labels:values.filter(v=>v.display_label!==null)
          .sort((a,b)=>BigInt(a.label_position)<BigInt(b.label_position)?-1:1).map(v=>({value:v.value,label:v.display_label}))}:{})});
      }
      if(canonical(filters)!==canonical(r.filters)) difference(r.id,'filters','declaration-differs');
      const orphan=(await db.query(`select count(*)::text n from public.attempt_answers a left join private.revision_question_memberships m using(revision_id,question_id)
        where a.revision_id=$1 and m.question_id is null`,[r.id])).rows[0].n;
      if(orphan!=='0') difference(r.id,'attemptAnswers','historical-reference-missing');
      report.evidence.push({revision:r.id,generation:r.generation??'',sourceDigest:digest.toString('hex')});
    }
    await db.query('commit'); report.complete=true; report.equivalent=report.mismatchCount===0; return report;
  } catch(error) { await db.query('rollback'); throw error; }
}
export async function finish(db:Client,report:Report) {
  if(!report.complete || !report.equivalent) throw new Error('Certificazione completa senza differenze richiesta.');
  for(const e of report.evidence) await db.query('select private.qs_bf_finish($1,$2,$3)',[e.revision,Buffer.from(e.sourceDigest,'hex'),e.generation]);
}
export function summary(report:Report) {
  return `Certificazione ${report.complete&&report.equivalent?'riuscita':'non riuscita'}: ${report.revisions} revisioni, ${report.questions} domande, ${report.mismatchCount} differenze.`;
}
export function writeReport(path:string,report:Report|Row) {
  writeFileSync(path,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
}
async function main() {
  const [action,project,path]=process.argv.slice(2);
  if(!['install','backfill','certify','finalize'].includes(action) || !path) throw new Error('Uso: tool.ts install|backfill|certify|finalize progetto file-report');
  if(existsSync(path) || existsSync(path+'.txt') || existsSync(path+'.before.json') || existsSync(path+'.after.json')) throw new Error('Usare un nuovo percorso per i rapporti.');
  const db=await openDisposable(process.env.SQS03_DATABASE_URL??'',project);
  try {
    if(action==='install') {await install(db); writeReport(path,{installed:true}); return;}
    const before=await captureLegacy(db);
    writeReport(path+'.before.json',before);
    if(action==='backfill') {
      const revisions=(await db.query('select id from public.edition_revisions order by id')).rows;
      for(const r of revisions) await copyRevision(db,r.id);
    }
    const report=await certify(db);report.environment={project,database:'postgres'};
    if(action==='finalize') await finish(db,report);
    const after=await captureLegacy(db);writeReport(path+'.after.json',after);
    report.preservation={equivalent:canonical(before)===canonical(after),tables:before.data.length,beforeDigest:hash(before),afterDigest:hash(after)};
    if(!report.preservation.equivalent) {report.equivalent=false;report.mismatchCount++;report.differences.push({revision:'',path:'legacyBaseline',code:'legacy-drift'});}
    writeReport(path,report);writeFileSync(path+'.txt',summary(report)+'\n',{mode:0o600,flag:'wx'});
    console.log(summary(report)); if(!report.equivalent) process.exitCode=1;
  } finally {await db.end();}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(error=>{
  const code=error && typeof error==='object' && 'code' in error?String(error.code):'operator-error';
  // Raw SQL/provider exceptions may contain answer data: emit only a safe code.
  const result={format:'italiano-in-pratica/question-storage-failure',formatVersion:1,complete:false,code};
  try {if(process.argv[4]) writeReport(process.argv[4],result);} catch { /* Keep original files intact. */ }
  console.error(`Operazione non riuscita (${code}). Nessuna attivazione eseguita.`);process.exitCode=1;
});
