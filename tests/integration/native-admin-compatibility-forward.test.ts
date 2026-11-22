import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { connect } from "../fixtures/question-storage";
import { copyRevision } from "../../scripts/question-storage/tool";
import { validateCertificationPage } from "@/lib/validation/revision-certification";
const migration="20261122000000_native_admin_compatibility.sql";
const quote=(v:string)=>`"${v.replaceAll('"','""')}"`;
it("installs additively, adopts only a certified legacy draft, preserves content/history and re-certifies before publication",async()=>{
 const owner=await connect(),name=`native_compat_${randomUUID().replaceAll("-","")}`;let db:Client|undefined,created=false;
 try {
  const ids=execFileSync("docker",["ps","-q","--filter","publish=55422"],{encoding:"utf8"}).trim().split(/\s+/).filter(Boolean);expect(ids).toHaveLength(1);
  const [container]=JSON.parse(execFileSync("docker",["inspect",ids[0]],{encoding:"utf8"}));
  expect(container.Config.Labels["com.supabase.cli.project"]).toMatch(/^iip-tests-[a-f0-9]{12}$/);
  expect(container.NetworkSettings.Ports["5432/tcp"]).toEqual([{HostIp:"127.0.0.1",HostPort:"55422"}]);
  const platform=execFileSync("docker",["exec",ids[0],"pg_dump","-U","postgres","-d","postgres","--schema-only","--schema=auth","--schema=extensions","--no-owner","--no-privileges","--no-publications","--no-subscriptions"],{encoding:"utf8",maxBuffer:16*1024*1024});
  await owner.query(`create database ${quote(name)}`);created=true;
  const url=new URL(process.env.TEST_DATABASE_URL!);url.pathname=`/${name}`;db=new Client({connectionString:url.href,ssl:false});await db.connect();
  await db.query(platform.replace(/^CREATE TRIGGER create_student_profile[^;]+;\n/gm,"").replace(/^\\(?:un)?restrict .*\n/gm,""));
  const files=readdirSync("supabase/migrations").filter(v=>v.endsWith(".sql")&&v<migration).sort();
  for(const file of files.filter(v=>v<"20261116000000")){await db.query("begin");await db.query(readFileSync(`supabase/migrations/${file}`,"utf8"));await db.query("commit");}
  await db.query(readFileSync("supabase/seed.sql","utf8"));
  await db.query("begin");await db.query(readFileSync("scripts/question-storage/helpers.sql","utf8"));await db.query("commit");
  // Small synthetic predecessor fixture only, not a retained-content campaign.
  for(const r of (await db.query("select id from public.edition_revisions order by id")).rows){
   await copyRevision(db,r.id);
   await db.query("select private.qs_bf_finish(revision_id,source_digest,generation) from private.revision_storage where revision_id=$1",[r.id]);
  }
  for(const file of files.filter(v=>v>="20261116000000")){await db.query("begin");await db.query(readFileSync(`supabase/migrations/${file}`,"utf8"));await db.query("commit");}
  const tables=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') order by 1,2")).rows;
  const snapshot=async()=>{const result=[];for(const t of tables)result.push({table:`${t.schemaname}.${t.tablename}`,...(await db!.query(`select count(*)::int n,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) hash from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0]});return result;};
  const before=await snapshot();await db.query("begin");await db.query(readFileSync(`supabase/migrations/${migration}`,"utf8"));await db.query("commit");expect(await snapshot()).toEqual(before);
  expect((await db.query("select enabled from private.admin_transport_gate")).rows[0].enabled).toBe(false);
  const draft=(await db.query("select r.id,s.generation,e.active_revision_id from public.edition_revisions r join private.revision_storage s on s.revision_id=r.id join public.quiz_editions e on e.id=r.edition_id where r.status='draft'")).rows[0];
  await db.query("select set_config('request.jwt.claims','{\"sub\":\"10000000-0000-4000-8000-000000000001\",\"role\":\"authenticated\"}',false)");
  const context=(await db.query("select public.qs_admin_context($1) data",[draft.id])).rows[0].data;
  expect(context.questionCount).toBe(Number((await db.query("select count(*) from private.revision_question_memberships where revision_id=$1",[draft.id])).rows[0].count));
  await db.query("select set_config('request.jwt.claims','',false)");
  const payload={revisionId:draft.id,generation:Number(draft.generation),activeRevisionId:draft.active_revision_id,operationId:randomUUID()};
  const actor="10000000-0000-4000-8000-000000000001";
  const invoke=async(operation:string,input:object,bridge="qs_admin_initialize")=>{
   await db!.query("begin");try{
    await db!.query("set local role service_role");await db!.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)");
    const result=(await db!.query(`select public.${bridge}($1,$2,$3) result`,[actor,operation,JSON.stringify(input)])).rows[0].result;
    expect((await db!.query("select current_setting('request.jwt.claims')::jsonb claims,current_setting('request.jwt.claim.sub') sub,current_setting('request.jwt.claim.role') role")).rows[0]).toEqual({claims:{role:"service_role"},sub:"",role:""});
    await db!.query("commit");return result;
   }catch(e){await db!.query("rollback");throw e;}
  };
  await expect(invoke("adopt",payload)).rejects.toMatchObject({code:"55000"});
  await db.query("update private.admin_transport_gate set enabled=true");
  const readyBaseline=await snapshot();
  await expect(invoke("adopt",{...payload,generation:payload.generation+1})).rejects.toMatchObject({code:"40001"});
  const adopted=await invoke("adopt",payload);expect(await invoke("adopt",payload)).toMatchObject({...adopted,replayed:true});
  await expect(invoke("adopt",{...payload,activeRevisionId:null})).rejects.toMatchObject({code:"40001"});
  expect((await db.query("select backend,state from private.revision_storage where revision_id=$1",[draft.id])).rows[0]).toEqual({backend:"versions",state:"copying"});
  const after=await snapshot();
  // Only draft header/registry/derived readiness and its new copy job may change.
  const changed=new Set(["public.edition_revisions","private.revision_storage","private.revision_summaries","private.revision_validation","private.draft_copy_jobs"]);
  expect(after.filter(v=>!changed.has(v.table))).toEqual(readyBaseline.filter(v=>!changed.has(v.table)));
  expect((await db.query("select count(*)::int n from private.qs_draft_adoptions")).rows[0].n).toBe(0);
  const target={revisionId:draft.id,generation:adopted.generation,activeRevisionId:draft.active_revision_id};
  await expect(invoke("publish",{...target,ruleVersion:"question-storage-v1"},"qs_admin_transport")).rejects.toMatchObject({code:"40001"});
  await invoke("cert-begin",target,"qs_admin_transport");let status;
  for(let i=0;i<30;i++){
   const request={revisionId:draft.id,generation:adopted.generation,limit:100};
   const page=await invoke("cert-page",request,"qs_admin_transport");status=page.status;if(status!=="running")break;
   await invoke("cert-attest",{...request,step:page.step,pageHash:page.pageHash,errors:validateCertificationPage(page)},"qs_admin_transport");
  }
  expect(status).toBe("complete");await invoke("publish",{...target,ruleVersion:"question-storage-v1"},"qs_admin_transport");
  expect((await db.query("select active_revision_id from public.quiz_editions where id=(select edition_id from public.edition_revisions where id=$1)",[draft.id])).rows[0].active_revision_id).toBe(draft.id);
  const final=await snapshot();for(const table of ["public.attempts","public.attempt_answers","auth.users","public.profiles","public.revision_questions","public.revision_answer_keys","private.question_versions","private.question_version_keys"])expect(final.find(v=>v.table===table)).toEqual(before.find(v=>v.table===table));
 }finally{await db?.end();if(created)await owner.query(`drop database ${quote(name)}`);await owner.end();}
},60000);
