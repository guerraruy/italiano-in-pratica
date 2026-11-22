import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { conjugationQuiz } from "../fixtures/import-schema";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ admin: vi.fn(), service: vi.fn() }));
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: mocks.admin }));
vi.mock("@/lib/supabase/grading", () => ({ createGradingClient: mocks.service }));
import { saveImport } from "@/lib/admin/import";
import { getScalableContext } from "@/lib/admin/scalable-imports";
import { createCorrection } from "@/lib/admin/revisions";
import { publishDraft } from "@/lib/admin/publication";
import { certifyNativePage } from "@/lib/admin/scalable-publication";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { prepare } from "@/lib/question-storage/retrieval";
let f: Awaited<ReturnType<typeof openTransportFixture>>;
let admin: ReturnType<typeof f.client>;
let retained: unknown;
async function original() {
 return (await f.db.query("select r.id,md5(to_jsonb(r)::text) header,(select md5(string_agg(to_jsonb(q)::text,'' order by question_id)) from public.revision_questions q where q.revision_id=r.id) questions,(select md5(string_agg(to_jsonb(k)::text,'' order by question_id)) from public.revision_answer_keys k where k.revision_id=r.id) keys from public.edition_revisions r where r.edition_id='30000000-0000-4000-8000-000000000001' order by r.id")).rows;
}
beforeAll(async () => {
 f = await openTransportFixture(); admin=f.client();
 expect((await admin.auth.signInWithPassword({email:f.actor.email,password:f.actor.password})).error).toBeNull();
 mocks.admin.mockResolvedValue({user:{id:f.actor.id},client:admin});mocks.service.mockReturnValue(f.service);
 process.env.SCALABLE_ADMIN_TRANSPORT_ENABLED="1";
 retained=await original(); await f.gate(true);
});
afterAll(async () => { if(f) { expect(await original()).toEqual(retained); await f.close(); } delete process.env.SCALABLE_ADMIN_TRANSPORT_ENABLED; });
const doc = () => { const q=conjugationQuiz();q.quiz.slug=`native-compat-${randomUUID()}`;return q; };
async function initialize(input: object, actor=f.actor.id, client=f.service) {
 return client.rpc("qs_admin_initialize",{actor_id:actor,operation:"import",input});
}
async function imported() {
 const q=doc(); const saved=await saveImport(JSON.stringify(q),"new-edition","paste");
 if(!saved.success) throw Error("Synthetic import failed");
 const ctx=await getScalableContext(saved.id);if(!ctx)throw Error("Missing native context");
 const family=(await f.db.query("select quiz_id from public.quiz_editions where id=$1",[ctx.groupId])).rows[0].quiz_id;
 f.trackFamily(family);return {q,ctx};
}
it("creates a native family/import, edits, certifies, publishes, forks, and serves a six-question learner attempt",async()=>{
 const {q,ctx}=await imported();expect(ctx).toMatchObject({backend:"versions",status:"draft",copyState:"complete",transportEnabled:true,questionCount:6});
 expect((await f.db.query("select import_origin,import_fingerprint from public.edition_revisions where id=$1",[ctx.revisionId])).rows[0]).toMatchObject({import_origin:"paste",import_fingerprint:expect.stringMatching(/^[a-f0-9]{64}$/)});
 expect((await f.db.query("select count(*)::int n from public.revision_questions where revision_id=$1",[ctx.revisionId])).rows[0].n).toBe(0);
 const member=(await f.db.query("select version_id from private.revision_question_memberships where revision_id=$1 and question_id=$2",[ctx.revisionId,q.questions[0].id])).rows[0];
 const edited=await f.invoke("edit",{revisionId:ctx.revisionId,groupId:ctx.groupId,generation:ctx.generation,activeRevisionId:null,operationId:randomUUID(),action:"edit",origin:"editor",rawSha256:"a".repeat(64),questions:[{id:q.questions[0].id,expectedVersion:member.version_id,question:{...q.questions[0],prompt:"Coniuga la forma richiesta."}}]});
 const target={revisionId:ctx.revisionId,generation:edited.generation,activeRevisionId:null};
 await expect(publishDraft(ctx.revisionId,{generation:target.generation,activeRevisionId:null})).rejects.toMatchObject({status:409});
 let status;
 for(let i=0;i<20;i++){status=await certifyNativePage(target);if(status.status!=="running")break;}
 expect(status?.status).toBe("complete");
 await publishDraft(ctx.revisionId,{generation:target.generation,activeRevisionId:null});
 expect((await f.db.query("select active_revision_id from public.quiz_editions where id=$1",[ctx.groupId])).rows[0].active_revision_id).toBe(ctx.revisionId);
 const guest=f.client(),filters={verb:["andare"],tense:["passato prossimo"]};
 const prep=await prepare(guest,{editionId:ctx.groupId,filters});expect(prep.selectedCount).toBe(6);
 const started=await startAttempt(guest,{editionId:ctx.groupId,filters},"c".repeat(64));
 expect(started.questions).toHaveLength(6);expect(JSON.stringify(started)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id/);
 const answers=started.questions.map(item=>({questionId:item.id,answer:(q.questions.find(x=>x.id===item.id) as {acceptedAnswers:string[]}).acceptedAnswers[0]}));
 const result=await submitAttempt({envelope:started.envelope,answers},"c".repeat(64),()=>f.service);expect(result.correct).toBe(6);
 await expect(submitAttempt({envelope:started.envelope,answers},"forged-session",()=>f.service)).rejects.toBeDefined();
 const retry=await startAttempt(guest,{editionId:ctx.groupId,filters,previousEnvelope:started.envelope},"c".repeat(64));expect(retry.attemptId).not.toBe(started.attemptId);
 expect(retry.questions.map(x=>x.id)).not.toEqual(started.questions.map(x=>x.id));
 expect((await guest.from("revision_answer_keys").select("*").eq("revision_id",ctx.revisionId)).error).not.toBeNull();
 const correction=await createCorrection(ctx.revisionId,{operationId:randomUUID()});
 const copying=await getScalableContext(correction.id);expect(copying).toMatchObject({backend:"versions",status:"draft"});
 let step=0;for(let i=0;i<10;i++){const p=await f.invoke("copy",{revisionId:correction.id,step,limit:100});step=p.step;if(p.state==="complete")break;}
 expect((await getScalableContext(correction.id))?.copyState).toBe("complete");
 expect((await f.db.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1",[correction.id])).rows[0].n).toBe(6);
 await expect(f.db.query("update private.question_versions set prompt='alterata' where version_id=$1",[member.version_id])).rejects.toMatchObject({code:"23514"});
 expect(await original()).toEqual(retained);
});
it("retires every obsolete overload and fences direct authenticated revision writes",async()=>{
 const rows=(await f.db.query("select oid::regprocedure::text signature,has_function_privilege('anon',oid,'EXECUTE') anon,has_function_privilege('authenticated',oid,'EXECUTE') authenticated,has_function_privilege('service_role',oid,'EXECUTE') service from pg_proc where pronamespace='public'::regnamespace and proname=any($1)",[["import_quiz_draft","create_quiz_correction","publish_quiz_draft","save_quiz_draft","append_quiz_questions"]])).rows;
 expect(rows).toHaveLength(5);for(const r of rows)expect(r).toMatchObject({anon:false,authenticated:false,service:false});
 for(const client of [f.client(),admin,f.service]) {
  expect((await client.rpc("create_quiz_correction",{source_id:"40000000-0000-4000-8000-000000000001"})).error?.code).toBe("42501");
 }
 const {ctx}=await imported();
 expect((await admin.from("edition_revisions").insert({edition_id:ctx.groupId,number:2,title:"Non autorizzata",settings:ctx.settings})).error?.code).toBe("42501");
 expect((await admin.from("edition_revisions").update({status:"published"}).eq("id",ctx.revisionId).select("id")).data).toEqual([]);
 expect((await getScalableContext(ctx.revisionId))?.status).toBe("draft");
 const legacy=(await f.db.query("select id,quiz_id,updated_at::text version,active_revision_id from public.quiz_editions where id='30000000-0000-4000-8000-000000000001'")).rows[0];
 const beforeGroups=(await f.db.query("select to_jsonb(e) data from public.quiz_editions e where quiz_id=$1 order by id",[legacy.quiz_id])).rows;
 expect((await admin.rpc("manage_quiz_edition",{edition_id:legacy.id,expected_version:legacy.version,expected_active_revision:legacy.active_revision_id,operation:"copy",new_number:2,new_title:"Copia"})).error?.code).toBe("P0002");
 // FOR SHARE cannot see a source through the new restrictive mutation policy.
 expect((await f.db.query("select to_jsonb(e) data from public.quiz_editions e where quiz_id=$1 order by id",[legacy.quiz_id])).rows).toEqual(beforeGroups);
});
it("keeps both gates and live authorization, rejects forged actors and rolls back invalid imports",async()=>{
 const q=doc(),input={document:q,action:"new-edition",origin:"paste",fingerprint:"b".repeat(64)};
 for(const client of [f.client(),admin])expect((await initialize(input,f.actor.id,client)).error?.code).toBe("42501");
 for(const state of ["pending","rejected","suspended"]) {
  const identity=await f.identity("student",state);expect((await initialize(input,identity.id)).error?.code).toBe("42501");
 }
 const unverified=await f.identity("admin","approved");
 await f.db.query("update auth.users set email_confirmed_at=null where id=$1",[unverified.id]);expect((await initialize(input,unverified.id)).error?.code).toBe("42501");
 expect((await initialize({...input,actorId:f.actor.id})).error?.code).toBe("22023");
 await f.gate(false);expect((await initialize(input)).error?.code).toBe("55000");await f.gate(true);
 const invalid=structuredClone(q);invalid.questions[0].type="text-input";delete (invalid.questions[0] as {acceptedAnswers?:string[]}).acceptedAnswers;
 expect((await initialize({...input,document:invalid})).error).not.toBeNull();
 expect((await f.db.query("select count(*)::int n from public.quizzes where slug=$1",[q.quiz.slug])).rows[0].n).toBe(0);
 process.env.SCALABLE_ADMIN_TRANSPORT_ENABLED="0";
 await expect(saveImport(JSON.stringify(q),"new-edition","paste")).rejects.toBeDefined();process.env.SCALABLE_ADMIN_TRANSPORT_ENABLED="1";
});

it("creates another native group and a full replacement draft without changing the published pointer",async()=>{
 const {q,ctx}=await imported();
 q.edition.number=2;
 const saved=await saveImport(JSON.stringify(q),"new-edition","file");if(!saved.success)throw Error("Synthetic import failed");
 const second=await getScalableContext(saved.id);expect(second?.groupId).not.toBe(ctx.groupId);
 const target={revisionId:saved.id,generation:second!.generation!,activeRevisionId:null};
 let status;for(let i=0;i<20;i++){status=await certifyNativePage(target);if(status.status!=="running")break;}expect(status?.status).toBe("complete");
 await publishDraft(saved.id,{generation:target.generation,activeRevisionId:null});
 q.edition.title="Nuova bozza esplicita";
 const replacement=await saveImport(JSON.stringify(q),"draft-revision","paste");if(!replacement.success)throw Error("Synthetic import failed");
 const next=await getScalableContext(replacement.id);expect(next).toMatchObject({backend:"versions",copyState:"complete",questionCount:6,activeRevisionId:saved.id});
 expect((await f.db.query("select source_revision_id from public.edition_revisions where id=$1",[replacement.id])).rows[0].source_revision_id).toBe(saved.id);
 await expect(saveImport(JSON.stringify(q),"draft-revision","paste")).rejects.toMatchObject({status:409});
 expect((await f.db.query("select active_revision_id from public.quiz_editions where id=$1",[next!.groupId])).rows[0].active_revision_id).toBe(saved.id);
});
