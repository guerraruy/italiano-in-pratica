import { randomUUID } from "node:crypto";
import { beforeAll,afterAll,it,expect,vi } from "vitest";
import { openHistoryFixture } from "../fixtures/history";
import { listHistory,getHistoryDetail,getProgress,encodeCursor } from "@/lib/history/queries";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>client}));
let f:Awaited<ReturnType<typeof openHistoryFixture>>,client:ReturnType<typeof f.client>,learner:Awaited<ReturnType<typeof f.identity>>,other:typeof learner;
let attempt:string;
async function login(user:typeof learner) {const c=f.client();expect((await c.auth.signInWithPassword(user)).error).toBeNull();return c;}
beforeAll(async()=>{f=await openHistoryFixture();learner=await f.identity("student");other=await f.identity("student");client=await login(learner);attempt=await f.saved(learner.id);});
afterAll(async()=>{await f?.close();});
it("reads original ordered questions, option order, raw responses, stored grade and explanations",async()=>{
  const d=(await getHistoryDetail(attempt))!;expect(d.summary).toMatchObject({title:"Articoli originali",revision_number:1,item_count:2,correct_count:1});
  expect(d.questions.map(q=>q.prompt)).toEqual(["Scelta originale.","Frase originale."]);
  expect(d.questions[0]).toMatchObject({options:[{id:"b",text:"gli"},{id:"a",text:"lo"}]});
  expect(d.result.items).toEqual([{questionId:"choice",type:"multiple-choice",answer:"b",correct:false,correctAnswers:["a"],explanation:"Spiegazione originale."},{questionId:"typed",type:"text-input",answer:"  È  ",correct:true,correctAnswers:["è"],explanation:"Spiegazione originale."}]);
});
it("returns the same detail after correction, rename, withdrawal and archive",async()=>{
  const original=await getHistoryDetail(attempt);
  await f.db.query("update public.quiz_editions set active_revision_id=$1,display_name='Nome successivo' where id=$2",[f.newRevision,f.edition]);
  for(const visibility of ["published","unpublished","archived"]) {
    await f.db.query("update public.quiz_editions set visibility=$1 where id=$2",[visibility,f.edition]);
    expect(await getHistoryDetail(attempt)).toEqual(original);expect((await listHistory()).rows[0].title).toBe("Articoli originali");
    expect((await client.from("revision_answer_keys").select("*").eq("revision_id",f.revision)).data).toEqual([]);
    expect((await client.from("revision_questions").select("*").eq("revision_id",f.revision)).data).toEqual([]);
  }
});
it("paginates equal microsecond timestamps deterministically with no duplicates and ignores new preceding rows",async()=>{
  for(let i=0;i<43;i++)await f.saved(learner.id);
  const expected=(await f.db.query("select id from public.attempts where user_id=$1 order by submitted_at desc,id desc",[learner.id])).rows.map(r=>r.id);
  const first=await listHistory();expect(first.rows.map(r=>r.id)).toEqual(expected.slice(0,20));
  const inserted=await f.saved(learner.id,{time:"2026-10-02T10:00:00.123457Z"});
  const second=await listHistory(first.next!);const third=await listHistory(second.next!);
  expect([...first.rows,...second.rows,...third.rows].map(r=>r.id)).toEqual(expected);expect(third.next).toBeNull();
  expect((await listHistory()).rows[0].id).toBe(inserted);
});
it("empty history and progress have no fake result; weighted mixed-size attempts are counted separately",async()=>{
  client=await login(other);expect((await listHistory()).rows).toEqual([]);expect(await getProgress()).toEqual({attempts:0,total:0,correct:0,latest:null,groups:[]});
  await f.saved(other.id,{total:1,correct:0});await f.saved(other.id,{total:2,correct:1});
  const p=await getProgress();expect(p).toMatchObject({attempts:2,total:3,correct:1,groups:[{attempts:2,total:3,correct:1}]});client=await login(learner);
});
it("cross-user IDs, random and invalid IDs are indistinguishable; forged owner parameters cannot change scope",async()=>{
  client=await login(other);expect(await getHistoryDetail(attempt)).toBeNull();expect(await getHistoryDetail(randomUUID())).toBeNull();expect(await getHistoryDetail("invalid")).toBeNull();
  expect((await listHistory()).rows.every(r=>r.id!==attempt)).toBe(true);
  expect((await client.from("attempts").select("*").eq("user_id",learner.id)).data).toEqual([]);
  expect((await client.from("attempt_answers").select("*").eq("attempt_id",attempt)).data).toEqual([]);
  expect((await client.rpc("get_my_attempt",{target_id:attempt,user_id:learner.id})).error).not.toBeNull();client=await login(learner);
});
it.each(["guest","pending","rejected","suspended","unverified","admin"])("denies %s at trusted helper and direct RPC boundaries",async status=>{
  const previous=client;
  try {
    if(status==="guest")client=f.client();
    else {const user=await f.identity(status==="admin"?"admin":"student",["pending","rejected","suspended"].includes(status)?status:"approved");client=await login(user);if(status==="unverified")await f.db.query("update auth.users set email_confirmed_at=null where id=$1",[user.id]);}
    for(const call of [()=>listHistory(),()=>getHistoryDetail(attempt),()=>getProgress()])await expect(call()).rejects.toMatchObject({status:status==="guest"?401:403});
    for(const [name,args] of [["list_my_attempts",{}],["get_my_attempt",{target_id:attempt}],["get_my_progress",{}]] as const)expect((await client.rpc(name,args)).error).not.toBeNull();
  } finally {client=previous;}
});
it("live suspension and verification removal invalidate an already authenticated session",async()=>{
  client=await login(learner);
  for(const state of ["suspended","verification"]) {
    try {
      if(state==="suspended")await f.db.query("update public.profiles set approval_status='suspended' where id=$1",[learner.id]);
      else await f.db.query("update auth.users set email_confirmed_at=null where id=$1",[learner.id]);
      await expect(getHistoryDetail(attempt)).rejects.toMatchObject({status:403});expect((await client.rpc("get_my_attempt",{target_id:attempt})).error?.code).toBe("42501");
      expect((await client.from("attempts").select("*")).data).toEqual([]);expect((await client.from("attempt_answers").select("*")).data).toEqual([]);
    } finally {await f.db.query("update auth.users set email_confirmed_at=now() where id=$1",[learner.id]);await f.db.query("update public.profiles set approval_status='approved' where id=$1",[learner.id]);}
  }
  await client.auth.signOut();await expect(listHistory()).rejects.toMatchObject({status:401});client=await login(learner);
});
it("rejects malformed pagination and direct half-cursors without disclosing data",async()=>{
  await expect(listHistory("not-valid")).rejects.toThrow("pagina");
  expect((await client.rpc("list_my_attempts",{before_time:"2026-10-01T10:00:00Z"})).error?.code).toBe("22023");
  expect((await client.rpc("list_my_attempts",{before_time:"infinity",before_id:attempt})).error?.code).toBe("22023");
  expect((await listHistory(encodeCursor({submitted_at:"2020-01-01T00:00:00Z",id:randomUUID()}))).rows).toEqual([]);
});
it("returns only selected historical keys with no draft/provenance/profile fields",async()=>{
  const data=(await client.rpc("get_my_attempt",{target_id:attempt})).data;
  expect(Object.keys(data).sort()).toEqual(["id","edition_id","title","group_number","family_title","revision_number","submitted_at","item_count","correct_count","items"].sort());
  expect(JSON.stringify(data)).not.toMatch(/email|fingerprint|import_origin|editor_id|user_id|Titolo corretto|Spiegazione corretta/);
  const defs=(await f.db.query("select p.proname,p.prosecdef,p.proconfig,pg_get_userbyid(p.proowner) owner,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('service_role',p.oid,'execute') service_role from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[])",[["list_my_attempts","get_my_attempt","get_my_progress"]])).rows;
  expect(defs).toHaveLength(3);for(const d of defs){expect(d.anon).toBe(false);expect(d.service_role).toBe(false);expect(d.prosecdef).toBe(true);expect(d.owner).toBe("postgres");expect(d.proconfig).toContain('search_path=""');}
});
it("aggregates different exercise groups by their stable identity without loading answer rows",async()=>{
  const user=await f.identity("student");const previous=client;client=await login(user);
  try {
    await f.saved(user.id,{correct:1,total:2});
    const original=(await f.db.query("select e.id edition_id,e.active_revision_id revision_id,q.question_id from public.quiz_editions e join public.revision_questions q on q.revision_id=e.active_revision_id where e.id='30000000-0000-4000-8000-000000000005' order by q.position limit 1")).rows[0];
    const id=randomUUID();
    await f.db.query("insert into public.attempts(id,user_id,edition_id,revision_id,item_count,correct_count) values ($1,$2,$3,$4,1,1)",[id,user.id,original.edition_id,original.revision_id]);
    await f.db.query("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values ($1,$2,$3,0,'risposta storica',true)",[id,original.revision_id,original.question_id]);
    const p=await getProgress();expect(p).toMatchObject({attempts:2,total:3,correct:2});expect(p.groups).toHaveLength(2);expect(new Set(p.groups.map(g=>g.edition_id))).toEqual(new Set([f.edition,original.edition_id]));
  } finally {client=previous;}
});
it("refuses incomplete original ordering rather than inventing a question",async()=>{
  const id=await f.saved(learner.id);
  await f.db.query("delete from public.attempt_answers where attempt_id=$1 and position=1",[id]);
  await expect(getHistoryDetail(id)).rejects.toThrow("dati originali");
  await f.db.query("delete from public.attempts where id=$1",[id]);
});
