import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { connect } from './question-storage';
import { install, copyRevision, certify, finish } from '../../scripts/question-storage/tool';
export { copyRevision, certify, finish };
export async function setup() { const db=await connect(); await install(db); return db; }
export async function fixture(db:Client, published=true) {
  const quiz=randomUUID(),edition=randomUUID(),revision=randomUUID(),draft=randomUUID();
  await db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Verifica migrazione','grammar:articoli')",[quiz,`bf-${quiz}`]);
  await db.query('insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)',[edition,quiz]);
  for(const [id,n] of [[revision,1],[draft,2]]) {
    await db.query(`insert into public.edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,$3,'Revisione sintetica',
      '{"shuffleQuestions":true,"shuffleOptions":true,"correctionMode":"after-submit"}',
      '[{"key":"subtopic","label":"Argomento","values":["uno","due"],"labels":[{"value":"due","label":"Secondo"},{"value":"uno","label":"Primo"}]}]')`,[id,edition,n]);
    await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values
      ($1,'Choice',3,'multiple-choice','Scegli l’articolo.', '{"category":"articoli","subtopic":"uno"}','[{"id":"b","text":"gli"},{"id":"a","text":"lo"}]'),
      ($1,'Text',9,'text-input','Scrivi è, è e l’apostrofo.\nNota: prova.', '{"category":"articoli","subtopic":"due"}',null)`,[id]);
    await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation) values
      ($1,'Choice','multiple-choice','a',null,'Spiegazione protetta.'),($1,'Text','text-input',null,ARRAY['è l’amica',' è  l''amica '],null)`,[id]);
  }
  if(published) {
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1",[revision]);
    await db.query("update public.quiz_editions set active_revision_id=$1,visibility='published' where id=$2",[revision,edition]);
  }
  return {quiz,edition,revision,draft};
}
export async function original(db:Client) {
  const excluded=['question_versions','question_version_keys','revision_storage','revision_question_memberships','revision_filter_definitions','revision_filter_values','revision_summaries','revision_inventory','revision_slot_counts','import_batches','revision_validation','revision_validation_errors'];
  const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') and not (schemaname='private' and tablename=any($1)) order by 1,2",[excluded])).rows;
  const data=[];
  const quote=(s:string)=>'"'+s.replaceAll('"','""')+'"';
  for(const t of tables) data.push({...t,...(await db.query(`select count(*)::text count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) fingerprint from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0]});
  return {data,
    policies:(await db.query("select * from pg_policies where schemaname in ('public','private','auth') order by schemaname,tablename,policyname")).rows,
    constraints:(await db.query("select oid,pg_get_constraintdef(oid),convalidated from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) order by oid")).rows,
    grants:(await db.query("select c.oid,c.relacl::text,c.relrowsecurity,c.relowner from pg_class c where relnamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) order by oid")).rows,
    functions:(await db.query("select p.oid,pg_get_functiondef(p.oid),proacl::text,proowner from pg_proc p where pronamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) and proname not like 'qs_bf_%' and proname not in ('qs_child_guard','qs_registry_guard') order by oid")).rows};
}
