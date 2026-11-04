import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => clientScope.getStore() ?? client }));
import { getDraftPreview, getPublishedRevisionPreview, saveImport } from "@/lib/admin/import";
import { publishDraft } from "@/lib/admin/publication";
import { saveDraft } from "@/lib/admin/editor";
import { getRevisionHistory, createCorrection } from "@/lib/admin/revisions";
import { POST } from "@/app/api/admin/revisions/[id]/correction/route";
import { GET as detail } from "@/app/api/admin/revisions/[id]/route";
import { GET as history } from "@/app/api/admin/editions/[id]/revisions/route";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession } from "@/lib/attempts/envelope";
// Keep delayed authorization work bound to its own identity, even after its caller stops waiting.
const clientScope = new AsyncLocalStorage<SupabaseClient>();
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
async function published() {
  const data = basicQuiz(); data.quiz.slug = `revisions-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste");
  if (!saved.success) throw new Error("Fixture import failed");
  const p = await getDraftPreview(saved.id);
  await publishDraft(saved.id, {version:p.version,activeRevisionId:p.activeRevisionId});
  return { id:saved.id, ...await getPublishedRevisionPreview(saved.id) };
}
const context = (id:string) => ({params:Promise.resolve({id})});
const request = (id:string,input:unknown={},origin="http://localhost") => POST(new NextRequest(`http://localhost/api/admin/revisions/${id}/correction`,{method:"POST",headers:{origin,"content-type":"application/json"},body:typeof input === "string" ? input : JSON.stringify(input)}),context(id));
const state = async (id:string) => (await fixture.db.query("select to_jsonb(r) revision,to_jsonb(e) edition from edition_revisions r join quiz_editions e on e.id=r.edition_id where r.id=$1",[id])).rows[0];
let permissionTarget: Awaited<ReturnType<typeof published>>;
beforeAll(async () => {
  fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client();
  expect((await client.auth.signInWithPassword(admin)).error).toBeNull();
  permissionTarget = await published();
});
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin");
    // Owner-only removal of THIS suite's synthetic immutable snapshots.
    await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`, [slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
    await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
const permissionCases: Array<{label:string;role:string|null;status:string;revoked:boolean;expected:401|403}> = [
  {label:"guest",role:null,status:"pending",revoked:false,expected:401},
  ...["approved","pending","rejected","suspended"].map(status=>({label:`student/${status}`,role:"student",status,revoked:false,expected:403 as const})),
  ...["pending","rejected","suspended"].map(status=>({label:`admin/${status}`,role:"admin",status,revoked:false,expected:403 as const})),
  {label:"admin/revoked verification",role:"admin",status:"approved",revoked:true,expected:403},
  {label:"forged student signup metadata",role:"student",status:"pending",revoked:false,expected:403},
];
it.each(permissionCases)("denies history/detail/correction and direct RPC for $label",async({role,status,revoked,expected})=>{
  const p=permissionTarget;
  const actor=fixture.client();
  if(role){
    // identity() deliberately supplies forged admin/approved signup metadata.
    const identity=await fixture.identity(role,status);
    const signed=await actor.auth.signInWithPassword(identity);
    expect(signed.error).toBeNull();expect(signed.data.user?.id).toBe(identity.id);
    if(revoked)await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1",[identity.id]);
  }
  await clientScope.run(actor,async()=>{
    expect((await request(p.id)).status).toBe(expected);
    expect((await detail(new Request("http://localhost"),context(p.id))).status).toBe(expected);
    expect((await history(new Request("http://localhost"),context(p.editionId))).status).toBe(expected);
    await expect(createCorrection(p.id,{})).rejects.toMatchObject({status:expected});
    await expect(getRevisionHistory(p.editionId)).rejects.toMatchObject({status:expected});
    await expect(getPublishedRevisionPreview(p.id)).rejects.toMatchObject({status:expected});
    expect((await actor.rpc("create_quiz_correction",{source_id:p.id})).error).not.toBeNull();
    expect((await actor.from("edition_revisions").select("*").eq("id",p.id)).data ?? []).toEqual([]);
    expect((await actor.from("revision_answer_keys").select("*").eq("revision_id",p.id)).data ?? []).toEqual([]);
  });
});
it("copies exact current content into an isolated draft with lineage, unique numbering, original provenance and authenticated audit", async()=>{
  const p=await published(); const before=await state(p.id);
  const response=await request(p.id); expect(response.status).toBe(201); expect(response.headers.get("cache-control")).toBe("private, no-store");
  const result=await response.json(); expect(Object.keys(result).sort()).toEqual(["id","success"]);
  const draft=await getDraftPreview(result.id); expect(draft.data).toEqual(p.data); expect(draft.revisionNumber).toBe(2);
  expect(draft.audit.sourceRevisionId).toBe(p.id); expect(draft.audit.editedBy).toBe(admin.id); expect(draft.audit.publishedAt).toBeNull(); expect(draft.fingerprint).toBe(p.fingerprint); expect(draft.origin).toBe(p.origin);
  expect(await state(p.id)).toEqual(before);
  const listing=await getRevisionHistory(p.editionId); expect(listing.revisions.map(r=>r.status)).toEqual(["draft","published"]);
  const detailResponse=await detail(new Request("http://localhost"),context(p.id)); expect(detailResponse.headers.get("cache-control")).toBe("private, no-store"); expect((await detailResponse.json()).data).toEqual(p.data);
  expect((await fixture.client().from("revision_questions").select("*").eq("revision_id",result.id)).data).toEqual([]);
  expect((await fixture.client().from("published_revisions").select("id").eq("id",result.id)).data).toEqual([]);
});
it("rejects invalid inputs, foreign ownership, nonpublished/archived sources, duplicates and stale active revisions",async()=>{
  const p=await published(); const before=await state(p.id);
  for(const value of ["{",{role:"admin"},{editionId:randomUUID()},{approved:true},null]) expect((await request(p.id,value)).status).toBe(400);
  expect((await request(p.id,"x".repeat(16385))).status).toBe(413);
  expect((await request(p.id,{},"https://evil.example")).status).toBe(403);
  expect((await request("invalid")).status).toBe(400); expect((await request(randomUUID())).status).toBe(409);
  const created=await createCorrection(p.id,{}); expect((await request(created.id)).status).toBe(409); expect((await request(p.id)).status).toBe(409);
  const foreign=await published();
  expect((await client.from("edition_revisions").update({source_revision_id:foreign.id}).eq("id",created.id)).error?.code).toBe("23514");
  expect((await client.from("edition_revisions").update({edition_id:foreign.editionId}).eq("id",created.id)).error?.code).toBe("23514");
  const draft=await getDraftPreview(created.id); const changed=structuredClone(draft.data); changed.questions.forEach(q=>{q.metadata={category:"preposizioni"};});
  await expect(saveDraft(created.id,draft.version,JSON.stringify(changed))).rejects.toMatchObject({status:422});
  await publishDraft(created.id,{version:draft.version,activeRevisionId:p.id}); expect((await request(p.id)).status).toBe(409);
  await fixture.db.query("update quiz_editions set visibility='archived' where id=$1",[p.editionId]); expect((await request(created.id)).status).toBe(409);
  expect((await state(p.id)).revision).toEqual(before.revision);
});
it("serializes duplicate corrections and concurrent imports without colliding numbers or partially copying snapshots",async()=>{
  const p=await published(); const responses=await Promise.all([request(p.id),request(p.id)]); expect(responses.map(r=>r.status).sort()).toEqual([201,409]);
  const other=await published(); const [correction, imported]=await Promise.all([createCorrection(other.id,{}),saveImport(JSON.stringify(other.data),"draft-revision","paste")]);
  expect(imported.success).toBe(true); expect((await getDraftPreview(correction.id)).data).toEqual(other.data);
  const rows=(await getRevisionHistory(other.editionId)).revisions; expect(rows.map(r=>r.number)).toEqual([3,2,1]); expect(rows.filter(r=>r.source_revision_id===other.id)).toHaveLength(1);
});
it("rolls back revision allocation, questions and keys when a late copy insert fails",async()=>{
  const p=await published(); const before=await getRevisionHistory(p.editionId);
  await fixture.db.query("begin");
  try {
    await fixture.db.query(`create function public.revisions_test_failure() returns trigger language plpgsql as $$ begin if NEW.revision_id<>'${p.id}'::uuid then raise exception 'Injected copy failure'; end if; return NEW; end $$`);
    await fixture.db.query("create trigger revisions_test_failure before insert on revision_answer_keys for each row execute function revisions_test_failure()");
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:admin.id,role:"authenticated"})]); await fixture.db.query("set local role authenticated"); await fixture.db.query("savepoint correction");
    await expect(fixture.db.query("select create_quiz_correction($1)",[p.id])).rejects.toMatchObject({code:"P0001"});
    await fixture.db.query("rollback to savepoint correction"); await fixture.db.query("reset role");
    expect((await fixture.db.query("select count(*)::int count from edition_revisions where edition_id=$1",[p.editionId])).rows[0].count).toBe(1);
  } finally { await fixture.db.query("rollback"); }
  expect(await getRevisionHistory(p.editionId)).toEqual(before); const draft=await createCorrection(p.id,{}); expect((await getDraftPreview(draft.id)).revisionNumber).toBe(2);
});
it("preserves live content during edits, immutable history, old signed grading and unrelated editions after correction publication",async()=>{
  const saved={...process.env}; process.env.ATTEMPT_SIGNING_SECRET=randomBytes(32).toString("hex"); process.env.NEXT_PUBLIC_SUPABASE_URL=process.env.TEST_SUPABASE_URL; process.env.SUPABASE_SERVICE_ROLE_KEY=process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  try {
    const p=await published(); const original=await getPublishedRevisionPreview(p.id);
    const untouched=async()=> (await fixture.db.query("select jsonb_agg(to_jsonb(e) order by e.id) editions,(select jsonb_agg(to_jsonb(a) order by a.id) from attempts a) attempts from quiz_editions e where e.id<>$1",[p.editionId])).rows;
    const others=await untouched(); const guest=fixture.client(); const session=newAnonymousSession(); const old=await startAttempt(guest,{editionId:p.editionId,filters:{}},session);
    const created=await createCorrection(p.id,{}); const draft=await getDraftPreview(created.id); const changed=structuredClone(draft.data);
    changed.questions.forEach(q=>{q.prompt="Testo corretto"; q.explanation="Spiegazione riservata della correzione"; if(q.type==="text-input")q.acceptedAnswers=["risposta nuova"];else q.correctOptionId="b";});
    expect((await saveDraft(created.id,draft.version,JSON.stringify(changed))).success).toBe(true);
    expect((await startAttempt(guest,{editionId:p.editionId,filters:{}},session)).revisionId).toBe(p.id);
    const ready=await getDraftPreview(created.id); await publishDraft(created.id,{version:ready.version,activeRevisionId:p.id});
    expect((await getPublishedRevisionPreview(p.id)).data).toEqual(original.data); expect((await getPublishedRevisionPreview(p.id)).audit).toEqual(original.audit);
    const answers=old.questions.map(q=>{const source=p.data.questions.find(item=>item.id===q.id)!;return{questionId:q.id,answer:source.type==="text-input"?source.acceptedAnswers[0]:source.correctOptionId};});
    expect(await submitAttempt({envelope:old.envelope,answers},session)).toMatchObject({correct:2,total:2,percentage:100});
    const fresh=await startAttempt(guest,{editionId:p.editionId,filters:{}},session); expect(fresh.revisionId).toBe(created.id); expect(JSON.stringify(fresh)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|Spiegazione riservata/);
    expect(await submitAttempt({envelope:fresh.envelope,answers},session)).toMatchObject({correct:0,total:2,percentage:0});
    expect((await guest.from("revision_questions").select("*").eq("revision_id",p.id)).data).toEqual([]);
    for(const table of ["edition_revisions","revision_questions","revision_answer_keys"]) {
      const query=client.from(table).delete(); expect((await query.eq(table==="edition_revisions"?"id":"revision_id",p.id)).error?.code).toBe("23514");
    }
    expect((await client.from("revision_answer_keys").update({explanation:"Riscritta"}).eq("revision_id",p.id)).error?.code).toBe("23514");
    const listing=await getRevisionHistory(p.editionId); expect(listing.activeRevisionId).toBe(created.id); expect(listing.revisions.map(r=>r.status)).toEqual(["published","published"]); expect(await untouched()).toEqual(others);
  } finally {for(const name of ["ATTEMPT_SIGNING_SECRET","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"]){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}}
});
it("exposes only an authenticated invoker function with a fixed search path and no service role or anonymous execution",async()=>{
  const row=(await fixture.db.query("select p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_quiz_correction' ")).rows[0];
  expect(row).toMatchObject({prosecdef:false,anon:false,authenticated:true,service:false}); expect(row.proconfig).toContain('search_path=""');
});

it("paginates more than 1,000 revision audit entries within the selected edition without keys",async()=>{
  const p=await published();
  await fixture.db.query("insert into edition_revisions(edition_id,number,title,settings,filters,edited_by) select edition_id,n,'Bozza sintetica',settings,filters,$2 from edition_revisions cross join generate_series(2,1005) n where id=$1",[p.id,admin.id]);
  const result=await getRevisionHistory(p.editionId); expect(result.revisions).toHaveLength(1005); expect(new Set(result.revisions.map(r=>r.id)).size).toBe(1005); expect(result.revisions[0].number).toBe(1005); expect(result.revisions[1004].id).toBe(p.id);
  expect(JSON.stringify(result)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|import_fingerprint/);
});

it("rejects self, circular, draft, missing, foreign and forward lineage even in direct admin writes",async()=>{
  const p=await published(); const foreign=await published();
  const correction=await createCorrection(p.id,{});
  const base={edition_id:p.editionId,title:p.data.edition.title,settings:p.data.edition.settings,filters:p.data.filters};
  const self=randomUUID();
  for(const source of [self,randomUUID(),foreign.id,correction.id]) {
    const result=await client.from("edition_revisions").insert({...base,id:self,number:3,source_revision_id:source});
    expect(result.error?.code).toBe("23514"); expect(result.error?.message).toContain("revisione pubblicata precedente");
  }
  // A source reference is permanent from creation, including removing it or
  // attaching it later to a previously unrelated import draft.
  for(const source of [null,correction.id,foreign.id]) {
    expect((await client.from("edition_revisions").update({source_revision_id:source}).eq("id",correction.id)).error?.code).toBe("23514");
  }
  const imported=await saveImport(JSON.stringify(p.data),"draft-revision","paste");
  if(!imported.success)throw new Error("Fixture import failed");
  expect((await client.from("edition_revisions").update({source_revision_id:p.id}).eq("id",imported.id)).error?.code).toBe("23514");
  // Leave a numbering gap, publish a later snapshot, then try to point back
  // from that gap to the higher-numbered published source.
  await fixture.db.query("update edition_revisions set number=10 where id=$1",[correction.id]);
  const ready=await getDraftPreview(correction.id); await publishDraft(correction.id,{version:ready.version,activeRevisionId:p.id});
  expect((await client.from("edition_revisions").insert({...base,number:4,source_revision_id:correction.id})).error?.code).toBe("23514");
  const next=await createCorrection(correction.id,{});
  expect((await client.from("edition_revisions").update({number:4}).eq("id",next.id)).error?.code).toBe("23514");
  expect((await getDraftPreview(next.id)).audit.sourceRevisionId).toBe(correction.id);
  expect((await getPublishedRevisionPreview(correction.id)).audit.sourceRevisionId).toBe(p.id);
  const guard=(await fixture.db.query("select p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='guard_correction_lineage'")).rows[0];
  expect(guard).toMatchObject({prosecdef:false,anon:false,authenticated:false}); expect(guard.proconfig).toContain('search_path=""');
});
