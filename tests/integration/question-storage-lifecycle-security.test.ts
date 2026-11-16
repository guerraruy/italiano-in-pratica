import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { connect, identity, published, impact, management, manage, copy, allocate, remove } from "../fixtures/question-storage-lifecycle";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let db: Client;
beforeAll(async()=>{db=await connect();await identity(db);});afterAll(async()=>{await db?.end();});
it('denies every private lifecycle object to all application roles and keeps operational wrappers closed',async()=>{
 for(const role of ['anon','authenticated','service_role']){
  for(const fn of ['qs_delete_group(uuid,text,text,boolean)','qs_manage_group(jsonb)','qs_allocate_group(jsonb)','qs_allocation_status(jsonb)','qs_deleting(uuid)','qs_detaching(uuid,uuid)'])expect((await db.query("select has_function_privilege($1,$2,'execute') allowed",[role,`private.${fn}`])).rows[0].allowed).toBe(false);
  for(const table of ['lifecycle_intents','draft_copy_jobs','question_versions','question_version_keys']){
   expect((await db.query("select has_table_privilege($1,$2,'select,insert,update,delete') allowed",[role,`private.${table}`])).rows[0].allowed).toBe(false);
   expect((await db.query('select relrowsecurity from pg_class where oid=$1::regclass',[`private.${table}`])).rows[0].relrowsecurity).toBe(true);
  }
 }
 for(const name of ['qs_begin_draft','qs_copy_draft_page','qs_edit_items','qs_apply_batch','qs_begin_validation','qs_publish','qs_recover'])await expect(db.query(`select public.${name}('{}')`)).rejects.toMatchObject({code:'55000'});
});
it('rejects actual guest/learner/admin ineligibility and cross-actor replay without revealing impact',async()=>{
 const auth=await openAdminAuthFixture();const f=await published(db),c=await copy(db,f);
 try{
  for(const role of ['student','admin'])for(const status of ['pending','approved','rejected','suspended','unverified']){
   const actor=await auth.identity(role,status==='unverified'?'approved':status,true);
   const client=auth.client();await client.auth.signInWithPassword(actor);
   if(status==='unverified')await auth.db.query('update auth.users set email_confirmed_at=null where id=$1',[actor.id]);
   await identity(db,actor.id);
   if(role==='admin'&&status==='approved'){
    expect((await client.rpc('preview_quiz_group_deletion',{group_id:f.groupId})).error).toBeNull();
    await expect(allocate(db,c.input)).rejects.toMatchObject({code:'40001'});
    await auth.db.query("update public.profiles set approval_status='suspended' where id=$1",[actor.id]);
    await expect(manage(db,await management(db,f.groupId))).rejects.toMatchObject({code:'42501'});
   }else{
    expect((await client.rpc('preview_quiz_group_deletion',{group_id:f.groupId})).error?.code).toBe('42501');
    await expect(impact(db,f.groupId)).rejects.toMatchObject({code:'42501'});
    await expect(allocate(db,c.input)).rejects.toMatchObject({code:'42501'});
   }
  }
  await identity(db,null);await expect(impact(db,f.groupId)).rejects.toMatchObject({code:'42501'});
 }finally{await identity(db);await remove(db,c.result.groupId);await remove(db,f.groupId);await auth.close();}
});
it('requires real lifecycle authority, exact ELIMINA and fresh fingerprint; ignores forged caller context',async()=>{
 await db.query('begin');
 try{
  const f=await published(db),legacyId=randomUUID();
  // Retained legacy publication in the same mixed-backend group, never a pointer rollback API.
  await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) select $1,edition_id,2,'Pubblicazione precedente',settings from public.edition_revisions where id=$2",[legacyId,f.revisionId]);
  await db.query("insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'retained',0,'text-input','Articolo sintetico','{\"category\":\"articoli\"}')",[legacyId]);
  await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) values($1,'retained','text-input',array['lo'])",[legacyId]);
  await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1",[legacyId]);
  const p=await impact(db,f.groupId);
  const negatives: Array<[string,unknown[],string]>=[
   ["select private.qs_delete_group($1,$2,'elimina')",[f.groupId,p.fingerprint],'22023'],
   ["select private.qs_delete_group($1,$2,'ELIMINA')",[f.groupId,'0'.repeat(64)],'P0002'],
   ["update public.quiz_editions set active_revision_id=$1 where id=$2",[legacyId,f.groupId],'42501'],
   ["update public.quiz_editions set visibility='unpublished',active_revision_id=null where id=$1",[f.groupId],'42501'],
   ['delete from private.question_versions where edition_id=$1',[f.groupId],'23514'],
   ["update private.question_version_keys set explanation='forgiata' where edition_id=$1",[f.groupId],'23514'],
   ["select public.delete_quiz_group($1,$2,'ELIMINA')",[f.groupId,p.fingerprint],'55000'],
  ];
  for(const [sql,args,code]of negatives){await db.query('savepoint denied');await db.query("select set_config('app.deleting_group',$1,true)",[f.groupId]);await expect(db.query(sql,args)).rejects.toMatchObject({code});await db.query('rollback to savepoint denied');}
  expect(await impact(db,f.groupId)).toEqual(p);
  await db.query('savepoint forged');await db.query('set local role authenticated');
  await expect(db.query("insert into private.lifecycle_intents values(pg_current_xact_id(),$1,auth.uid(),'delete',null,'published',null,null)",[f.groupId])).rejects.toMatchObject({code:'42501'});await db.query('rollback to savepoint forged');
 }finally{await db.query('rollback');}
});
