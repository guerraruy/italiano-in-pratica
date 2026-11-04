import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, pronounQuiz, expandedPool } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => clientScope.getStore() ?? client }));
import { getDraftPreview, getPublishedRevisionPreview, saveImport } from "@/lib/admin/import";
import { createCorrection, getRevisionHistory } from "@/lib/admin/revisions";
import { publishDraft } from "@/lib/admin/publication";
import { saveDraft } from "@/lib/admin/editor";
import { getEditionLifecycle, manageEdition } from "@/lib/admin/edition-lifecycle";
import { POST } from "@/app/api/admin/editions/[id]/lifecycle/route";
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
  const data = basicQuiz(); data.quiz.slug = `lifecycle-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste");
  if (!saved.success) throw new Error("Fixture import failed");
  const p = await getDraftPreview(saved.id); await publishDraft(saved.id, {version:p.version,activeRevisionId:p.activeRevisionId});
  const preview = await getPublishedRevisionPreview(saved.id);
  return { ...preview, id: saved.id, state: await getEditionLifecycle(preview.editionId) };
}
type State = Awaited<ReturnType<typeof getEditionLifecycle>>;
const input = (s:State,operation="copy",number=2) => ({ operation,version:s.updated_at,activeRevisionId:s.active_revision_id,...(operation==="copy"?{number,title:`Versione ${number}`}:{}) });
const rpcInput = (s:State,operation="copy",number=2) => ({edition_id:s.id,expected_version:s.updated_at,expected_active_revision:s.active_revision_id,operation,new_number:operation==="copy"?number:null,new_title:operation==="copy"?`Versione ${number}`:null});
const request=(id:string,body:unknown,origin="http://localhost")=>POST(new NextRequest(`http://localhost/api/admin/editions/${id}/lifecycle`,{method:"POST",headers:{origin,"content-type":"application/json"},body:typeof body==="string"?body:JSON.stringify(body)}),{params:Promise.resolve({id})});
const snapshots=async(id:string)=>(await fixture.db.query("select to_jsonb(r) revision,(select jsonb_agg(to_jsonb(q) order by position) from revision_questions q where q.revision_id=r.id) questions,(select jsonb_agg(to_jsonb(k) order by question_id) from revision_answer_keys k where k.revision_id=r.id) keys from edition_revisions r where r.id=$1",[id])).rows[0];
let permissionTarget: Awaited<ReturnType<typeof published>>;
beforeAll(async()=>{
  fixture=await openAdminAuthFixture();admin=await fixture.identity();client=fixture.client();
  expect((await client.auth.signInWithPassword(admin)).error).toBeNull();
  permissionTarget=await published();
});
afterAll(async()=>{
  if(!fixture)return;
  try {
    await fixture.db.query("begin");
    // Remove only this suite’s stored-history fixtures before content teardown.
    await fixture.db.query("delete from attempts where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    await fixture.db.query("set local session_replication_role='replica'");
    await fixture.db.query("delete from edition_lifecycle_metadata where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    for(const table of ["revision_answer_keys","revision_questions"])await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`,[slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))",[slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)",[slugs]); await fixture.db.query("commit");
  } finally {await fixture.close();}
});
const permissionCases: Array<{label:string;role:string|null;status:string;revoked:boolean;expected:401|403}> = [
  {label:"guest",role:null,status:"pending",revoked:false,expected:401},
  ...["approved","pending","rejected","suspended"].map(status=>({label:`student/${status}`,role:"student",status,revoked:false,expected:403 as const})),
  ...["pending","rejected","suspended"].map(status=>({label:`admin/${status}`,role:"admin",status,revoked:false,expected:403 as const})),
  {label:"admin/revoked verification",role:"admin",status:"approved",revoked:true,expected:403},
];
it.each(permissionCases)("denies every lifecycle mutation/read and direct RPC for $label",async({role,status,revoked,expected})=>{
  const p=permissionTarget;
  const actor=fixture.client();
  if(role){
    const identity=await fixture.identity(role,status);
    const signed=await actor.auth.signInWithPassword(identity);
    expect(signed.error).toBeNull();expect(signed.data.user?.id).toBe(identity.id);
    if(revoked)await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1",[identity.id]);
  }
  await clientScope.run(actor,async()=>{
    await expect(getEditionLifecycle(p.editionId)).rejects.toMatchObject({status:expected});
    expect((await actor.rpc("rename_quiz_group", { group_id: p.editionId, expected_version: p.state.updated_at, expected_active_revision: p.id, group_name: "Nome negato" })).error).not.toBeNull();
    expect((await request(p.editionId, { operation: "rename", version: p.state.updated_at, activeRevisionId: p.id, title: "Nome negato" })).status).toBe(expected);
    for(const operation of ["copy","unpublish","archive"]){
      expect((await request(p.editionId,input(p.state,operation))).status).toBe(expected);
      await expect(manageEdition(p.editionId,input(p.state,operation))).rejects.toMatchObject({status:expected});
      expect((await actor.rpc("manage_quiz_edition",rpcInput(p.state,operation))).error).not.toBeNull();
      expect((await actor.from("edition_lifecycle_metadata").select("*")).data ?? []).toEqual([]);
    }
  });
});
it("keeps an authorization request scoped after its caller stops waiting",async()=>{
  let resume!:()=>void;
  const paused=new Promise<void>(resolve=>{resume=resolve;});
  const late=clientScope.run(fixture.client(),async()=>{
    await paused;
    return getEditionLifecycle(permissionTarget.editionId);
  });
  const denied=expect(late).rejects.toMatchObject({status:401});
  try{
    // Model a test deadline without deliberately timing out Vitest or leaving work behind.
    expect(await Promise.race([late.then(()=>"finished",()=>"denied"),Promise.resolve("caller stopped waiting")])).toBe("caller stopped waiting");
    expect((await getEditionLifecycle(permissionTarget.editionId)).id).toBe(permissionTarget.editionId);
  }finally{resume();await denied;}
  expect((await getEditionLifecycle(permissionTarget.editionId)).id).toBe(permissionTarget.editionId);
});
it("copies exact content/provenance under the same category to an independently editable draft without changing source or history",async()=>{
  const p=await published();const before=await snapshots(p.id); const savedHistory=(await fixture.db.query("select to_jsonb(a) item from attempts a order by id")).rows;
  const response=await request(p.editionId,input(p.state));expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");
  const result=await response.json();expect(Object.keys(result).sort()).toEqual(["id","success"]);
  const draft=await getDraftPreview(result.id);expect(draft.editionId).not.toBe(p.editionId);expect(draft.revisionNumber).toBe(1);
  expect(draft.data).toEqual({...p.data,edition:{...p.data.edition,number:2,title:"Versione 2"}});
  expect(draft.audit.sourceRevisionId).toBeNull();expect(draft.audit.editedBy).toBe(admin.id);expect(draft.fingerprint).toBe(p.fingerprint);expect(draft.origin).toBe(p.origin);
  const edition=await getEditionLifecycle(draft.editionId);expect(edition).toMatchObject({visibility:"unpublished",active_revision_id:null,copied_from_revision_id:p.id,lifecycle_by:admin.id,quiz_id:p.state.quiz_id});
  expect(await getEditionLifecycle(p.editionId)).toEqual(p.state);
  const data=structuredClone(draft.data);data.questions.splice(0,1);data.questions.push({...data.questions[0],id:"new-independent",prompt:"Domanda aggiunta"});
  await saveDraft(result.id,draft.version,JSON.stringify(data));
  const changed=await getDraftPreview(result.id);expect(changed.data.questions).toEqual(data.questions);
  await publishDraft(result.id,{version:changed.version,activeRevisionId:null});
  const guest=fixture.client();const session=newAnonymousSession();
  for(const id of [p.editionId,draft.editionId])expect((await startAttempt(guest,{editionId:id,filters:{}},session)).revisionId).toBe(id===p.editionId?p.id:result.id);
  expect(await snapshots(p.id)).toEqual(before);expect((await fixture.db.query("select to_jsonb(a) item from attempts a order by id")).rows).toEqual(savedHistory);
  const rows=(await fixture.db.query("select q.primary_category,e.quiz_id from quiz_editions e join quizzes q on q.id=e.quiz_id where e.id=any($1)",[[p.editionId,draft.editionId]])).rows;expect(rows[0]).toEqual(rows[1]);
});
it("validates bounded strict inputs, rejects numbering collisions, missing/no-source targets and stale state without side effects",async()=>{
  const p=await published();const base=input(p.state);
  for(const body of [null,{}, {...base,number:0},{...base,number:2147483648},{...base,title:" "},{...base,title:"x".repeat(201)},{...base,score:100},{...base,operation:"delete"},{...input(p.state,"archive"),number:2},"{"])expect((await request(p.editionId,body)).status).toBe(400);
  expect((await request(p.editionId," ".repeat(17000))).status).toBe(413);
  expect((await request(p.editionId,base,"https://foreign.invalid")).status).toBe(403);
  expect((await request("bad-id",base)).status).toBe(400);
  expect((await request(randomUUID(),input(p.state,"archive"))).status).toBe(409);
  expect((await request(p.editionId,input(p.state,"copy",1))).status).toBe(409);
  expect((await request(p.editionId,{...base,version:"2000-01-01T00:00:00Z"})).status).toBe(409);
  expect((await request(p.editionId,{...base,activeRevisionId:randomUUID()})).status).toBe(404);
  expect((await request(p.editionId,{...base,activeRevisionId:null})).status).toBe(409);
  expect(await getEditionLifecycle(p.editionId)).toEqual(p.state);
  const copy=await manageEdition(p.editionId,base);const draft=await getDraftPreview(copy.id);const d=await getEditionLifecycle(draft.editionId);
  expect((await request(d.id,input(d))).status).toBe(409);
  expect((await request(d.id,input(d,"unpublish"))).status).toBe(409);
  expect((await client.rpc("manage_quiz_edition",{...rpcInput(p.state),operation:"delete"})).error?.code).toBe("22023");
  expect((await client.rpc("manage_quiz_edition",{...rpcInput(p.state),new_number:-1})).error?.code).toBe("22023");
});
it("serializes duplicate copies, copy/import numbering and conflicting visibility operations",async()=>{
  const p=await published();
  const copies=await Promise.allSettled([manageEdition(p.editionId,input(p.state)),manageEdition(p.editionId,input(p.state))]);
  expect(copies.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(copies.filter(r=>r.status==="rejected")).toHaveLength(1);
  const data=structuredClone(p.data);data.edition.number=3;data.edition.title="Versione 3";
  const race=await Promise.allSettled([manageEdition(p.editionId,input(p.state,"copy",3)),saveImport(JSON.stringify(data),"new-edition","paste")]);
  expect(race.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(race.filter(r=>r.status==="rejected")).toHaveLength(1);
  const visibility=await Promise.allSettled([manageEdition(p.editionId,input(p.state,"unpublish")),manageEdition(p.editionId,input(p.state,"archive"))]);
  expect(visibility.filter(r=>r.status==="fulfilled")).toHaveLength(1);expect(visibility.filter(r=>r.status==="rejected")).toHaveLength(1);
});
it("withdraws then archives without deleting pointers/snapshots/history; blocks new starts but grades pinned attempts and preserves other editions",async()=>{
  const p=await published();const before=await snapshots(p.id);
  // Storage foundation fixture only: no learner save/history feature is added.
  const storedId=randomUUID();
  await fixture.db.query("insert into attempts(id,user_id,edition_id,revision_id,item_count,correct_count) values($1,$2,$3,$4,2,2)",[storedId,admin.id,p.editionId,p.id]);
  for(const [position,q] of p.data.questions.entries())await fixture.db.query("insert into attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values($1,$2,$3,$4,$5,true)",[storedId,p.id,q.id,position,q.type==="text-input"?q.acceptedAnswers[0]:q.correctOptionId]);
  const saved=(await fixture.db.query("select to_jsonb(a) item from attempts a order by id")).rows;
  const savedAnswers=(await fixture.db.query("select to_jsonb(a) item from attempt_answers a where attempt_id=$1 order by position",[storedId])).rows;
  const copy=await manageEdition(p.editionId,input(p.state));const draft=await getDraftPreview(copy.id);await publishDraft(copy.id,{version:draft.version,activeRevisionId:null});
  const guest=fixture.client(),session=newAnonymousSession();
  const attempt=await startAttempt(guest,{editionId:p.editionId,filters:{}},session);
  const answers=attempt.questions.map(q=>{const source=p.data.questions.find(s=>s.id===q.id)!;return {questionId:q.id,answer:source.type==="text-input"?source.acceptedAnswers[0]:source.correctOptionId};});
  const environment={...process.env};
  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY=process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;process.env.NEXT_PUBLIC_SUPABASE_URL=process.env.TEST_SUPABASE_URL;
    for(const operation of ["unpublish","archive"]){
      const s=await getEditionLifecycle(p.editionId);await manageEdition(s.id,input(s,operation));
      const hidden=await getEditionLifecycle(s.id);expect(hidden.active_revision_id).toBe(p.id);expect(hidden.lifecycle_by).toBe(admin.id);expect(Date.parse(hidden.updated_at)).toBeGreaterThanOrEqual(Date.parse(s.updated_at));
      expect((await guest.from("quiz_editions").select("id").eq("id",s.id)).data).toEqual([]);
      expect((await guest.from("published_revisions").select("id").eq("id",p.id)).data).toEqual([]);
      expect((await guest.from("revision_answer_keys").select("*").eq("revision_id",p.id)).data??[]).toEqual([]);
      await expect(startAttempt(guest,{editionId:s.id,filters:{}},session)).rejects.toMatchObject({status:404});
      expect((await startAttempt(guest,{editionId:draft.editionId,filters:{}},session)).revisionId).toBe(copy.id);
      expect((await submitAttempt({envelope:attempt.envelope,answers},session)).correct).toBe(2);
      expect(await snapshots(p.id)).toEqual(before);expect((await getPublishedRevisionPreview(p.id)).data).toEqual(p.data);
      expect((await fixture.db.query("select to_jsonb(a) item from attempt_answers a where attempt_id=$1 order by position",[storedId])).rows).toEqual(savedAnswers);
    }
  } finally {process.env=environment;}
  expect((await fixture.db.query("select to_jsonb(a) item from attempts a order by id")).rows).toEqual(saved);
  const archived=await getEditionLifecycle(p.editionId);await expect(manageEdition(archived.id,input(archived,"archive"))).rejects.toMatchObject({status:409});
  // Archiving retains a usable immutable source for a separately published copy.
  expect((await manageEdition(archived.id,input(archived,"copy",3))).success).toBe(true);
});
it("rolls back the whole copied edition and audit when a late key insert fails",async()=>{
  const p=await published();const before=await getEditionLifecycle(p.editionId);
  await fixture.db.query(`create function public.lifecycle_test_failure() returns trigger language plpgsql as $$ begin if exists(select 1 from edition_revisions r join quiz_editions e on e.id=r.edition_id where r.id=NEW.revision_id and exists(select 1 from edition_lifecycle_metadata m where m.edition_id=e.id and m.copied_from_revision_id='${p.id}'::uuid)) then raise exception 'synthetic failure'; end if; return NEW; end $$`);
  await fixture.db.query("create trigger lifecycle_test_failure before insert on revision_answer_keys for each row execute function lifecycle_test_failure()");
  try {await expect(manageEdition(p.editionId,input(p.state))).rejects.toMatchObject({status:503});}
  finally {await fixture.db.query("drop trigger lifecycle_test_failure on revision_answer_keys");await fixture.db.query("drop function lifecycle_test_failure()");}
  expect(await getEditionLifecycle(p.editionId)).toEqual(before);
  expect((await fixture.db.query("select count(*)::int n from quiz_editions where quiz_id=$1",[p.state.quiz_id])).rows[0].n).toBe(1);
});
it("keeps copy provenance immutable and rejects foreign families/same-edition/draft source links",async()=>{
  const p=await published();const other=await published();const copy=await manageEdition(p.editionId,input(p.state));const draft=await getDraftPreview(copy.id);
  expect((await client.from("edition_lifecycle_metadata").update({copied_from_revision_id:null}).eq("edition_id",draft.editionId)).error?.code).toBe("23514");
  for(const source of [p.id,other.id,copy.id]){
    const target=source===copy.id?other.editionId:p.editionId;
    expect((await client.from("edition_lifecycle_metadata").insert({edition_id:target,copied_from_revision_id:source,lifecycle_by:admin.id})).error?.code).toBe("23514");
  }
  expect((await fixture.client().from("edition_lifecycle_metadata").select("*")).error).not.toBeNull();
  expect((await fixture.client().from("quiz_editions").select("*").eq("id",p.editionId)).data?.[0]).not.toHaveProperty("lifecycle_by");
  const funcs=(await fixture.db.query("select p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('service_role',p.oid,'EXECUTE') service from pg_proc p where p.proname='manage_quiz_edition'")).rows[0];
  expect(funcs).toMatchObject({prosecdef:false,anon:false,service:false});expect(funcs.proconfig).toContain('search_path=""');
});

it.each([undefined, "one-per-slot", "all-questions"] as const)("preserves selection policy %s through import, edit, publication, independent copy and correction history", async policy => {
  const data = expandedPool(pronounQuiz(), 3);
  data.quiz.slug = `lifecycle-${randomUUID()}`; slugs.push(data.quiz.slug);
  data.questions = data.questions.filter(q => q.metadata?.category === "direct-unstressed");
  data.filters[0].values = ["direct-unstressed"];
  if (policy !== undefined) data.edition.settings.questionSelection = policy;
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste");
  if (!saved.success) throw new Error("Fixture import failed");
  const imported = await getDraftPreview(saved.id);
  expect(imported.data.edition.settings).toEqual(data.edition.settings);
  const edited = structuredClone(imported.data); edited.questions[0].prompt = "Testo sintetico modificato.";
  await saveDraft(saved.id, imported.version, JSON.stringify(edited));
  const ready = await getDraftPreview(saved.id);
  expect(ready.data.edition.settings).toEqual(data.edition.settings);
  await publishDraft(saved.id, { version: ready.version, activeRevisionId: null });
  const original = await snapshots(saved.id);
  const source = await getEditionLifecycle(ready.editionId);
  const copy = await manageEdition(source.id, input(source));
  const copied = await getDraftPreview(copy.id);
  expect(copied.data.edition.settings).toEqual(data.edition.settings);
  expect(copied.data.questions).toEqual(edited.questions);
  expect(copied.editionId).not.toBe(source.id);
  await saveDraft(copy.id, copied.version, JSON.stringify(copied.data));
  const copyReady = await getDraftPreview(copy.id);
  await publishDraft(copy.id, { version: copyReady.version, activeRevisionId: null });
  const correction = await createCorrection(copy.id, {});
  const correctionDraft = await getDraftPreview(correction.id);
  expect(correctionDraft.data.edition.settings).toEqual(data.edition.settings);
  const corrected = structuredClone(correctionDraft.data); corrected.questions[0].prompt = "Correzione sintetica.";
  await saveDraft(correction.id, correctionDraft.version, JSON.stringify(corrected));
  const correctionReady = await getDraftPreview(correction.id);
  await publishDraft(correction.id, { version: correctionReady.version, activeRevisionId: copy.id });
  const history = await getRevisionHistory(copied.editionId);
  expect(history.revisions.map(r => r.id)).toEqual([correction.id, copy.id]);
  for (const id of [saved.id, copy.id, correction.id]) {
    const historical = await getPublishedRevisionPreview(id);
    expect(historical.data.edition.settings).toEqual(data.edition.settings);
    if (policy === undefined) expect(historical.data.edition.settings).not.toHaveProperty("questionSelection");
  }
  const session = newAnonymousSession(); const guest = fixture.client();
  for (const editionId of [source.id, copied.editionId]) {
    const attempt = await startAttempt(guest, { editionId, filters: { family: ["pronouns"], category: ["direct-unstressed"] } }, session);
    expect(attempt.questions).toHaveLength(policy === "all-questions" ? 24 : 8);
    expect(new Set(attempt.questions.map(q => q.id)).size).toBe(attempt.questions.length);
  }
  expect(await snapshots(saved.id)).toEqual(original);
});

it("renames group metadata with authorization, stale protection and audit without touching snapshots, drafts, signed grading or ownership", async () => {
  const p = await published();
  const correction = await createCorrection(p.id, {});
  const draftBefore = await snapshots(correction.id), publishedBefore = await snapshots(p.id);
  const guest = fixture.client(), session = newAnonymousSession();
  const attempt = await startAttempt(guest, { editionId: p.editionId, filters: {} }, session);
  const rename = { operation: "rename", version: p.state.updated_at, activeRevisionId: p.id, title: "Identificare il pronome" };
  expect((await request(p.editionId, { ...rename, title: " " })).status).toBe(400);
  expect((await request(p.editionId, { ...rename, title: "x".repeat(201) })).status).toBe(400);
  expect((await request(p.editionId, rename, "https://foreign.invalid")).status).toBe(403);
  for (const group_name of ["", " ", "\t\n", "x".repeat(201)]) {
    expect((await client.rpc("rename_quiz_group", { group_id: p.editionId, expected_version: p.state.updated_at, expected_active_revision: p.id, group_name })).error).not.toBeNull();
  }
  expect(await getEditionLifecycle(p.editionId)).toEqual(p.state);
  expect((await request(p.editionId, rename)).status).toBe(200);
  const renamed = await getEditionLifecycle(p.editionId);
  expect(renamed).toMatchObject({ display_name: rename.title, lifecycle_by: admin.id, active_revision_id: p.id, quiz_id: p.state.quiz_id });
  expect(renamed.updated_at).not.toBe(p.state.updated_at);
  expect((await request(p.editionId, rename)).status).toBe(409);
  expect((await guest.from("quiz_editions").select("display_name").eq("id", p.editionId)).data).toEqual([{ display_name: rename.title }]);
  expect(await snapshots(p.id)).toEqual(publishedBefore); expect(await snapshots(correction.id)).toEqual(draftBefore);
  const env = { ...process.env };
  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY; process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.TEST_SUPABASE_URL;
    const answers = attempt.questions.map(q => { const source = p.data.questions.find(s => s.id === q.id)!; return { questionId: q.id, answer: source.type === "text-input" ? source.acceptedAnswers[0] : source.correctOptionId }; });
    expect((await submitAttempt({ envelope: attempt.envelope, answers }, session)).percentage).toBe(100);
  } finally { process.env = env; }
  const funcs = (await fixture.db.query("select p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('service_role',p.oid,'EXECUTE') service from pg_proc p where p.proname='rename_quiz_group'")).rows[0];
  expect(funcs).toMatchObject({ prosecdef: false, anon: false, service: false }); expect(funcs.proconfig).toContain('search_path=""');
});
