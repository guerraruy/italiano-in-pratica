import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, conjugationQuiz, pronounQuiz } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { getDraftPreview, saveImport } from "@/lib/admin/import";
import { saveDraft } from "@/lib/admin/editor";
import { POST } from "@/app/api/admin/drafts/[id]/publish/route";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession } from "@/lib/attempts/envelope";
import { readCatalog } from "@/lib/catalog/queries";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
async function draft(data = basicQuiz(), action = "new-edition") {
  if (action === "new-edition") { data.quiz.slug = `publication-${randomUUID()}`; slugs.push(data.quiz.slug); }
  const result = await saveImport(JSON.stringify(data), action, "paste");
  if (!result.success) throw new Error("Fixture import failed");
  return { id: result.id, ...await getDraftPreview(result.id) };
}
const publish = (p: Awaited<ReturnType<typeof draft>>, input: unknown = { version: p.version, activeRevisionId: p.activeRevisionId }, origin = "http://localhost") => POST(new NextRequest(`http://localhost/api/admin/drafts/${p.id}/publish`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: typeof input === "string" ? input : JSON.stringify(input) }), { params: Promise.resolve({ id: p.id }) });
const rpcArgs = (p: Awaited<ReturnType<typeof draft>>) => ({ revision_id: p.id, expected_version: p.version, expected_active_revision: p.activeRevisionId, document: p.data });
const state = async (id: string) => (await fixture.db.query("select to_jsonb(r) revision,to_jsonb(e) edition from edition_revisions r join quiz_editions e on e.id=r.edition_id where r.id=$1", [id])).rows[0];
beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client(); await client.auth.signInWithPassword(admin); });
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
it("denies guests, every learner/admin approval state and unverified/revoked admins independently at HTTP and RPC boundaries", async () => {
  const p = await draft(); const original = client; const before = await state(p.id);
  client = fixture.client(); expect((await publish(p)).status).toBe(401); expect((await client.rpc("publish_quiz_draft", rpcArgs(p))).error).not.toBeNull();
  for (const [role, status, verified] of [["student","approved",true],["student","pending",true],["student","rejected",true],["student","suspended",true],["admin","pending",true],["admin","rejected",true],["admin","suspended",true],["admin","approved",false]] as const) {
    const identity = await fixture.identity(role, status, true); client = fixture.client();
    if (verified) await client.auth.signInWithPassword(identity);
    else { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [identity.id]); await client.auth.signInWithPassword(identity); await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [identity.id]); }
    expect((await publish(p)).status).toBe(403); expect((await client.rpc("publish_quiz_draft", rpcArgs(p))).error?.code).toBe("42501");
  }
  client = original;
  try {
    await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin.id]);
    expect((await publish(p)).status).toBe(403); expect((await client.rpc("publish_quiz_draft", rpcArgs(p))).error?.code).toBe("42501");
  } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin.id]); }
  expect(await state(p.id)).toEqual(before);
});
it("publishes only the chosen draft atomically with authenticated audit, fresh public catalog and no keys", async () => {
  const p = await draft(); const before = await state(p.id);
  expect(await readCatalog(fixture.client(), p.data.quiz.slug)).toEqual([]);
  const response = await publish(p); expect(response.status).toBe(200); expect(await response.json()).toEqual({ success: true }); expect(response.headers.get("cache-control")).toBe("private, no-store");
  const after = await state(p.id); expect(after.revision).toMatchObject({ status: "published", edited_by: admin.id, number: before.revision.number, import_fingerprint: before.revision.import_fingerprint }); expect(after.revision.published_at).not.toBeNull(); expect(after.edition).toMatchObject({ visibility: "published", active_revision_id: p.id });
  expect((await readCatalog(fixture.client(), p.data.quiz.slug))[0].editions).toMatchObject([{ number: 1, questionCount: 2 }]);
  const guest = fixture.client(); const publicRows = await guest.from("revision_questions").select("*").eq("revision_id", p.id); expect(JSON.stringify(publicRows.data)).not.toMatch(/acceptedAnswers|accepted_answers|correctOptionId|correct_option_id|explanation/);
  expect((await guest.from("revision_answer_keys").select("*").eq("revision_id", p.id)).error).not.toBeNull();
  expect((await publish(p)).status).toBe(409); expect((await client.from("revision_questions").update({ prompt: "Mutazione" }).eq("revision_id",p.id)).error?.code).toBe("23514"); expect((await client.from("edition_revisions").update({ title: "Mutazione" }).eq("id",p.id)).error?.code).toBe("23514");
});
it("final-validates incomplete conjugations, advertised combinations, pronouns, disabled shuffle and invalid stored answers without publishing", async () => {
  const missing = conjugationQuiz(); missing.questions.pop();
  const advertised = conjugationQuiz(); advertised.filters[1].values.push("presente");
  const pronouns = pronounQuiz(); pronouns.questions.pop();
  const shuffle = basicQuiz(); shuffle.edition.settings.shuffleQuestions = false;
  for (const data of [missing, advertised, pronouns, shuffle]) {
    const p = await draft(data); const before = await state(p.id); const response = await publish(p);
    expect(response.status).toBe(422); const result = await response.json(); expect(result.errors.length).toBeGreaterThan(0); expect(result.errors[0]).toHaveProperty("path"); expect(await state(p.id)).toEqual(before); expect(await readCatalog(fixture.client(), p.data.quiz.slug)).toEqual([]);
  }
  const p = await draft(); await fixture.db.query("update revision_answer_keys set correct_option_id='missing' where revision_id=$1 and type='multiple-choice'",[p.id]);
  expect((await publish(p)).status).toBe(503); expect((await state(p.id)).revision.status).toBe("draft");
});
it("rejects malformed, oversized, forged, cross-origin, stale, missing, archived and already-published operations", async () => {
  const p = await draft(); const before = await state(p.id);
  for (const input of ["{", "x".repeat(16385), {}, { version:p.version, activeRevisionId:null, role:"admin" }, { version:p.version,activeRevisionId:randomUUID() }]) expect((await publish(p,input)).status).toBeGreaterThanOrEqual(400);
  expect((await publish(p,undefined,"https://evil.example")).status).toBe(403);
  expect((await publish({...p,id:randomUUID()})).status).toBe(409);
  expect((await publish({...p,id:"invalid"})).status).toBe(400);
  expect(await state(p.id)).toEqual(before);
  const saved = await saveDraft(p.id,p.version,JSON.stringify(p.data)); expect(saved.success).toBe(true); expect((await publish(p)).status).toBe(409);
  const fresh = { id:p.id,...await getDraftPreview(p.id) }; await fixture.db.query("update quiz_editions set visibility='archived' where id=$1",[before.edition.id]); expect((await publish(fresh)).status).toBe(409);
});
it("compares the entire validated snapshot under lock, preserves category, and rolls back an activation failure", async () => {
  const p = await draft();
  await fixture.db.query("update revision_questions set prompt='Testo cambiato' where revision_id=$1 and position=0",[p.id]);
  expect((await client.rpc("publish_quiz_draft", rpcArgs(p))).error?.code).toBe("P0002"); expect((await state(p.id)).revision.status).toBe("draft");
  const fresh = { id:p.id,...await getDraftPreview(p.id) };
  const foreign = conjugationQuiz(); expect((await client.rpc("save_quiz_draft",{ revision_id:p.id,expected_version:fresh.version,document:{...foreign,quiz:p.data.quiz,edition:p.data.edition} })).error?.code).toBe("P0003");
  // Owner-only transactional fault injection after the revision UPDATE. Do not
  // install a lasting trigger or touch any other edition.
  const before = await state(p.id);
  await fixture.db.query("begin");
  try {
    await fixture.db.query(`create function public.publication_test_failure() returns trigger language plpgsql as $$ begin if NEW.id='${before.edition.id}'::uuid then raise exception 'Injected activation failure'; end if; return NEW; end $$`);
    await fixture.db.query("create trigger publication_test_failure before update on quiz_editions for each row execute function publication_test_failure()");
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:admin.id,role:"authenticated"})]); await fixture.db.query("set local role authenticated"); await fixture.db.query("savepoint publication");
    await expect(fixture.db.query("select publish_quiz_draft($1,$2,$3,$4)",[fresh.id,fresh.version,fresh.activeRevisionId,fresh.data])).rejects.toMatchObject({code:"P0001"});
    await fixture.db.query("rollback to savepoint publication"); await fixture.db.query("reset role");
    expect((await fixture.db.query("select status,published_at from edition_revisions where id=$1",[p.id])).rows[0]).toEqual({status:"draft",published_at:null});
  } finally { await fixture.db.query("rollback"); }
  expect(await state(p.id)).toEqual(before);
});
it("serializes duplicate and competing publications and rejects save/publication races without allocating revisions", async () => {
  const p = await draft(); const results = await Promise.all([publish(p),publish(p)]); expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  const a = await draft(p.data,"draft-revision"); const b = await draft(p.data,"draft-revision");
  const competing = await Promise.all([publish(a),publish(b)]); expect(competing.map(r=>r.status).sort()).toEqual([200,409]);
  const revisions = (await fixture.db.query("select number,status from edition_revisions where edition_id=$1 order by number",[(await state(p.id)).edition.id])).rows; expect(revisions.map(r=>r.number)).toEqual([1,2,3]); expect(revisions.filter(r=>r.status==='published')).toHaveLength(2);
  const c = await draft();
  const race = await Promise.all([publish(c),saveDraft(c.id,c.version,JSON.stringify(c.data)).catch(e=>e)]);
  if (race[0].status===200) { expect(race[1]).toMatchObject({status:409}); expect((await state(c.id)).revision.status).toBe("published"); }
  else { expect(race[0].status).toBe(409); expect(race[1]).toMatchObject({success:true}); expect((await state(c.id)).revision.status).toBe("draft"); }
});

it("keeps other editions and original signed attempts intact when an existing imported draft becomes active", async () => {
  const savedEnv = { ...process.env };
  process.env.ATTEMPT_SIGNING_SECRET = randomBytes(32).toString("hex");
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.TEST_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  const untouched = async () => (await fixture.db.query("select jsonb_agg(to_jsonb(e) order by e.id) editions,(select jsonb_agg(to_jsonb(a) order by a.id) from attempts a) attempts from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug<>all($1)",[slugs])).rows;
  const before = await untouched();
  try {
    const p = await draft(); expect((await publish(p)).status).toBe(200);
    const editionId = (await state(p.id)).edition.id;
    const session = newAnonymousSession(); const guest = fixture.client();
    const started = await startAttempt(guest,{editionId,filters:{}},session);
    const originalRows = async () => (await fixture.db.query("select to_jsonb(r) revision,(select jsonb_agg(to_jsonb(q) order by q.position) from revision_questions q where q.revision_id=r.id) questions,(select jsonb_agg(to_jsonb(k) order by k.question_id) from revision_answer_keys k where k.revision_id=r.id) keys from edition_revisions r where r.id=$1",[p.id])).rows;
    const old = await originalRows();
    const changed = structuredClone(p.data);
    for (const question of changed.questions) {
      if (question.type === "multiple-choice") question.correctOptionId = "b";
      else question.acceptedAnswers = ["risposta nuova"];
    }
    const next = await draft(changed,"draft-revision"); expect((await publish(next)).status).toBe(200);
    const answers = started.questions.map(q=>{ const source=p.data.questions.find(item=>item.id===q.id)!; return {questionId:q.id,answer:source.type==="multiple-choice"?source.correctOptionId:source.acceptedAnswers[0]}; });
    const result = await submitAttempt({envelope:started.envelope,answers},session); expect(result).toMatchObject({correct:2,total:2,percentage:100});
    const fresh = await startAttempt(guest,{editionId,filters:{}},session); expect(fresh.revisionId).toBe(next.id); expect(started.revisionId).toBe(p.id);
    expect(await originalRows()).toEqual(old); expect(await untouched()).toEqual(before);
  } finally {
    for (const name of ["ATTEMPT_SIGNING_SECRET","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"]) {
      if (savedEnv[name]===undefined) delete process.env[name]; else process.env[name]=savedEnv[name];
    }
  }
});

it("leaves a live edition and its complete public pool unchanged when an incomplete replacement fails final validation", async () => {
  const p = await draft(conjugationQuiz()); expect((await publish(p)).status).toBe(200);
  const live = await state(p.id); const catalog = await readCatalog(fixture.client(),p.data.quiz.slug);
  const incomplete = structuredClone(p.data); incomplete.questions.pop();
  const replacement = await draft(incomplete,"draft-revision");
  const before = await state(replacement.id); const response = await publish(replacement);
  expect(response.status).toBe(422); expect((await response.json()).errors.some((issue:{message:string})=>issue.message.includes("loro"))).toBe(true);
  expect(await state(p.id)).toEqual(live); expect(await state(replacement.id)).toEqual(before);
  expect(await readCatalog(fixture.client(),p.data.quiz.slug)).toEqual(catalog);
  expect((await fixture.client().from("revision_questions").select("question_id").eq("revision_id",replacement.id)).data).toEqual([]);
});

it("publishes variable-size all-question groups and pins grading across a selection-policy revision", async () => {
  const savedEnv = { ...process.env };
  process.env.ATTEMPT_SIGNING_SECRET = randomBytes(32).toString("hex");
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.TEST_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  try {
    for (const copies of [1, 3, 5, 10]) {
      const data = pronounQuiz();
      data.filters[0].values = ["direct-unstressed"];
      data.questions = data.questions.filter(q => q.metadata?.category === "direct-unstressed")
        .flatMap(q => Array.from({ length: copies }, (_, i) => ({ ...q, id: `${q.id}-${i}` })));
      data.edition.settings.questionSelection = "all-questions";
      const p = await draft(data);
      expect((await publish(p)).status).toBe(200);
      const editionId = p.editionId;
      const guest = fixture.client(); const session = newAnonymousSession();
      const attempt = await startAttempt(guest, { editionId, filters: { family: ["pronouns"], category: ["direct-unstressed"] } }, session);
      expect(attempt.questions).toHaveLength(8 * copies);
      expect(new Set(attempt.questions.map(q => q.id))).toEqual(new Set(data.questions.map(q => q.id)));
      expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
      await expect(startAttempt(guest, { editionId, filters: {}, questionSelection: "one-per-slot" }, session)).rejects.toMatchObject({ status: 400 });
      const original = await state(p.id);
      const revision = await draft(p.data, "draft-revision");
      revision.data.edition.settings.questionSelection = "one-per-slot";
      for (const q of revision.data.questions) if (q.type === "text-input") q.acceptedAnswers = ["risposta della nuova revisione"];
      const save = await saveDraft(revision.id, revision.version, JSON.stringify(revision.data)); expect(save.success).toBe(true);
      const freshDraft = { id: revision.id, ...await getDraftPreview(revision.id) };
      expect((await publish(freshDraft)).status).toBe(200);
      expect((await state(p.id)).revision).toEqual(original.revision);
      const answers = attempt.questions.map(q => {
        const source = data.questions.find(item => item.id === q.id)!;
        return { questionId: q.id, answer: source.type === "text-input" ? source.acceptedAnswers[0] : source.correctOptionId };
      });
      expect(await submitAttempt({ envelope: attempt.envelope, answers }, session)).toMatchObject({ total: 8 * copies, correct: 8 * copies, percentage: 100 });
      const retry = await startAttempt(guest, { editionId, filters: attempt.filters, previousEnvelope: attempt.envelope }, session);
      expect(retry.questions).toHaveLength(8); expect(retry.revisionId).toBe(revision.id);
      expect(retry.attemptId).not.toBe(attempt.attemptId);
    }
    for (const category of ["reflexive-unstressed", "reflexive-stressed", "ne", "reflexive-ne"]) {
      const data = basicQuiz(); data.edition.settings.questionSelection = "all-questions";
      data.questions = [{ id: "synthetic", type: "multiple-choice", prompt: "Esercizio sintetico.", metadata: { category }, options: [{ id: "a", text: "Prima" }, { id: "b", text: "Seconda" }], correctOptionId: "a" }];
      const p = await draft(data);
      expect((await client.from("edition_revisions").update({ settings: { ...data.edition.settings, questionSelection: "unsupported" } }).eq("id", p.id)).error?.code).toBe("23514");
      if (category === "ne") expect((await client.from("revision_questions").update({ metadata: { category: "ne", pronounVariant: "io" } }).eq("revision_id", p.id)).error?.code).toBe("23514");
      expect((await publish(p)).status).toBe(200);
      const session = newAnonymousSession();
      const attempt = await startAttempt(fixture.client(), { editionId: p.editionId, filters: { family: ["pronouns"], category: [category] } }, session);
      expect(attempt.questions).toHaveLength(1);
      expect(await submitAttempt({ envelope: attempt.envelope, answers: [{ questionId: "synthetic", answer: "a" }] }, session)).toMatchObject({ correct: 1, total: 1 });
      expect((await state(p.id)).revision.settings.questionSelection).toBe("all-questions");
    }
  } finally {
    for (const name of ["ATTEMPT_SIGNING_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (savedEnv[name] === undefined) delete process.env[name]; else process.env[name] = savedEnv[name];
    }
  }
}, 30000); // Eight publish/revision/grading scenarios must finish before fixture teardown.
