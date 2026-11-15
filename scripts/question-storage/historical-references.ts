/** Disposable-only preparation. No runtime import, backend switch or FK removal. */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client } from 'pg';
import type { Report } from './tool';
const {certify,openDisposable,writeReport}: typeof import('./tool') = await import(new URL('./tool.ts',import.meta.url).href);

export async function transition(db: Client, phase: 'add' | 'validate', report: Report) {
  if (!['add','validate'].includes(phase) || report.scope.kind !== 'all' || !report.complete || !report.equivalent || report.mismatchCount !== 0) {
    throw new Error('Certificazione completa senza differenze richiesta.');
  }
  await db.query('begin');
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='60s'");
    if (!(await db.query('select private.qs_bf_owner() allowed')).rows[0]?.allowed) throw new Error('Proprietario richiesto.');
    // Enforce the source/lifecycle freeze, not merely a caller assertion. Table
    // SHARE locks permit saves to immutable existing revisions, but stop writers.
    await db.query(`lock table public.quizzes,public.quiz_editions,public.edition_revisions,
      public.revision_questions,public.revision_answer_keys,private.revision_storage,
      private.revision_question_memberships,private.question_versions,private.question_version_keys,
      private.revision_filter_definitions,private.revision_filter_values in share mode`);
    const revisions=(await db.query('select id from public.edition_revisions order by id')).rows.map(r=>r.id as string);
    const evidence=new Map(report.evidence.map(e=>[e.revision,e]));
    if (evidence.size !== report.evidence.length || evidence.size !== revisions.length || !revisions.length || revisions.some(id=>!evidence.has(id))) throw new Error('Inventario delle revisioni cambiato.');
    for (const id of revisions) {
      const e=evidence.get(id)!;
      const row=(await db.query(`select generation::text,backend,state,source_digest=decode($2,'hex') source_matches,
        verified_digest=source_digest verified,verified_at is not null attested,
        private.qs_bf_digest($1)=decode($2,'hex') current_source
        from private.revision_storage where revision_id=$1`,[id,e.sourceDigest])).rows[0];
      if (!row || row.generation !== e.generation || row.backend !== 'legacy' || row.state !== 'ready' || !row.source_matches || !row.verified || !row.attested || !row.current_source) throw new Error('Certificazione scaduta o incompleta.');
      await db.query('select private.qs_bf_assert_equal($1)',[id]);
    }
    const orphans=(await db.query(`select count(*)::text n from public.attempt_answers a
      left join private.revision_question_memberships m using(revision_id,question_id)
      left join public.revision_questions q using(revision_id,question_id)
      where m.question_id is null or q.question_id is null`)).rows[0].n;
    if (orphans !== '0') throw new Error('Riferimenti storici incompleti.');
    const constraints=(await db.query(`select conname,confrelid::regclass::text target,convalidated,
      pg_get_constraintdef(oid) definition from pg_constraint
      where conrelid='public.attempt_answers'::regclass and contype='f'`)).rows;
    if (!constraints.some(c=>c.target==='revision_questions' || c.target==='public.revision_questions')) throw new Error('Vincolo storico mancante.');
    const existing=constraints.find(c=>c.conname==='attempt_answers_membership_fk');
    const definition='FOREIGN KEY (revision_id, question_id) REFERENCES private.revision_question_memberships(revision_id, question_id)';
    if (existing && existing.definition !== definition+(existing.convalidated?'':' NOT VALID')) throw new Error('Vincolo in conflitto.');
    if (phase==='add' && !existing) await db.query(readFileSync(new URL('./historical-references.sql',import.meta.url),'utf8'));
    if (phase==='validate') {
      if (!existing) throw new Error('Vincolo aggiuntivo mancante.');
      await db.query('alter table public.attempt_answers validate constraint attempt_answers_membership_fk');
    }
    await db.query('commit');
  } catch(error) { await db.query('rollback'); throw error; }
}
async function main() {
  const [phase,project,path]=process.argv.slice(2);
  if (!['add','validate'].includes(phase) || !path || existsSync(path)) throw new Error('Uso: historical-references.ts add|validate progetto rapporto');
  const db=await openDisposable(process.env.SQS04_DATABASE_URL??'',project);
  try {
    const report=await certify(db);
    await transition(db,phase as 'add'|'validate',report);
    writeReport(path,{format:'italiano-in-pratica/historical-references',formatVersion:1,phase,complete:true,legacyForeignKeyRetained:true});
    console.log('Riferimenti storici verificati; vincolo originale conservato.');
  } finally { await db.end(); }
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(()=>{
  console.error('Operazione non riuscita. Nessuna attivazione eseguita.');process.exitCode=1;
});
