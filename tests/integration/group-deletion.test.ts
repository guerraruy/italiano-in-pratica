import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz } from "@/tests/fixtures/import-schema";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { getDraftPreview, saveImport } from "@/lib/admin/import";
import { publishDraft } from "@/lib/admin/publication";
import { createCorrection } from "@/lib/admin/revisions";
import { getEditionLifecycle, manageEdition } from "@/lib/admin/edition-lifecycle";
import { deleteGroup, getGroupDeletionPreview } from "@/lib/admin/group-deletion";
import { GET, POST } from "@/app/api/admin/editions/[id]/deletion/route";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession } from "@/lib/attempts/envelope";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
const body = async (id: string) => ({ fingerprint: (await getGroupDeletionPreview(id)).fingerprint, confirmation: "ELIMINA" });
async function group(published = false, slug?: string, number = 1) {
  const document = basicQuiz(); document.quiz.slug = slug ?? `deletion-${randomUUID()}`; document.edition.number = number;
  if (!slug) slugs.push(document.quiz.slug);
  const saved = await saveImport(JSON.stringify(document), "new-edition", "paste");
  if (!saved.success) throw Error("Synthetic import failed");
  const preview = await getDraftPreview(saved.id);
  if (published) await publishDraft(saved.id, { version: preview.version, activeRevisionId: preview.activeRevisionId });
  return { id: preview.editionId, revision: saved.id, document };
}
const request = (id: string, input: unknown, origin = "http://localhost") => POST(new NextRequest(`http://localhost/api/admin/editions/${id}/deletion`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(input) }), { params: Promise.resolve({ id }) });
const originalStateQuery = readFileSync("supabase/migrations/20261031000000_permanent_group_deletion.sql", "utf8")
  .match(/create function private\.group_deletion_state[\s\S]*?as \$\$([\s\S]*?)\$\$;/)![1].replaceAll("group_id", "$1");
async function snapshot(id: string) { return (await fixture.db.query(`select (${originalStateQuery.trim().replace(/;$/, "")}) state`, [id])).rows[0].state; }
async function saveHistory(id: string, revision: string, user: string) {
  const attempt = (await fixture.db.query("insert into attempts(user_id,edition_id,revision_id,item_count,correct_count) values($1,$2,$3,1,1) returning id", [user, id, revision])).rows[0].id;
  const q = (await fixture.db.query("select question_id from revision_questions where revision_id=$1 order by position limit 1", [revision])).rows[0].question_id;
  await fixture.db.query("insert into attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values($1,$2,$3,0,'risposta privata',true)", [attempt, revision, q]);
  return attempt;
}
beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client(); await client.auth.signInWithPassword(admin); });
afterAll(async () => {
  if (!fixture) return;
  try {
    client = fixture.client(); await client.auth.signInWithPassword(admin);
    const groups = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows;
    for (const { id } of groups) await deleteGroup(id, await body(id));
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
  } finally { await fixture.close(); }
});
it("deletes only the selected unpublished group, preserving family/category and duplicate-named sibling", async () => {
  const a = await group(), b = await group(false, a.document.quiz.slug, 2);
  for (const id of [a.id, b.id]) {
    const state = await getEditionLifecycle(id);
    await manageEdition(id, { operation: "rename", version: state.updated_at, activeRevisionId: null, title: "Stesso nome" });
  }
  const sibling = await snapshot(b.id), preview = await getGroupDeletionPreview(a.id);
  expect(preview).toMatchObject({ displayName: "Stesso nome", published: false, revisionCount: 1, currentQuestions: a.document.questions.length, questionRecords: a.document.questions.length, attemptCount: 0 });
  expect(await deleteGroup(a.id, await body(a.id))).toEqual({ success: true });
  expect(await snapshot(a.id)).toBeNull(); expect(await snapshot(b.id)).toEqual(sibling);
  expect((await fixture.db.query("select primary_category from quizzes where slug=$1", [a.document.quiz.slug])).rows).toHaveLength(1);
});
it("deletes published revision history, keys, lineage and saved results; preserves users, unrelated attempts and independent copies", async () => {
  const a = await group(true), b = await group(true, a.document.quiz.slug, 2);
  const learner = await fixture.identity("student");
  const affected = await saveHistory(a.id, a.revision, learner.id), retained = await saveHistory(b.id, b.revision, learner.id);
  const correction = await createCorrection(a.revision, {}); const draft = await getDraftPreview(correction.id);
  await publishDraft(correction.id, { version: draft.version, activeRevisionId: draft.activeRevisionId });
  const state = await getEditionLifecycle(a.id);
  const copied = await manageEdition(a.id, { operation: "copy", version: state.updated_at, activeRevisionId: state.active_revision_id, number: 3, title: "Copia autonoma" });
  const copy = await getDraftPreview(copied.id);
  await publishDraft(copied.id, { version: copy.version, activeRevisionId: copy.activeRevisionId });
  const session = newAnonymousSession();
  const copyAttempt = await startAttempt(fixture.client(), { editionId: copy.editionId, filters: {} }, session);
  const copyCorrection = await createCorrection(copied.id, {}), revisedCopy = await getDraftPreview(copyCorrection.id);
  await publishDraft(copyCorrection.id, { version: revisedCopy.version, activeRevisionId: revisedCopy.activeRevisionId });
  const submission = { envelope: copyAttempt.envelope, answers: copyAttempt.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? q.options![0].id : "risposta" })) };
  const originalGrade = await submitAttempt(submission, session);
  const beforeCopy = await snapshot(copy.editionId), beforeSibling = await snapshot(b.id);
  const preview = await getGroupDeletionPreview(a.id);
  expect(preview).toMatchObject({ published: true, revisionCount: 2, questionRecords: a.document.questions.length * 2, attemptCount: 1, answerCount: 1, copyCount: 1 });
  const serialized = JSON.stringify(preview);
  expect(serialized).not.toMatch(/acceptedAnswers|correctOptionId|explanation|risposta privata|user_id|lifecycle_by/);
  await deleteGroup(a.id, await body(a.id));
  expect(await snapshot(a.id)).toBeNull(); expect(await snapshot(b.id)).toEqual(beforeSibling);
  const afterCopy = await snapshot(copy.editionId);
  expect(afterCopy.group.visibility).toBe("published");
  expect(afterCopy.revisions).toHaveLength(2);
  expect(await submitAttempt(submission, session)).toEqual(originalGrade);
  expect(afterCopy).toEqual({ ...beforeCopy, metadata: beforeCopy.metadata.map((m: object) => ({ ...m, copied_from_revision_id: null })) });
  expect((await fixture.db.query("select id from attempts where id=any($1) order by id", [[affected, retained]])).rows).toEqual([{ id: retained }]);
  expect((await fixture.db.query("select id from profiles where id=$1", [learner.id])).rows).toHaveLength(1);
  expect((await fixture.db.query("select * from revision_answer_keys where revision_id=any($1)", [[a.revision, correction.id]])).rows).toEqual([]);
});
it("rejects guests, all learner states, unapproved/unverified administrators in preview, handler and direct RPC", async () => {
  const a = await group(), input = await body(a.id), original = client;
  const denied = async (status: number) => {
    await expect(getGroupDeletionPreview(a.id)).rejects.toMatchObject({ status });
    expect((await request(a.id, input)).status).toBe(status);
    expect((await client.rpc("preview_quiz_group_deletion", { group_id: a.id })).error).not.toBeNull();
    expect((await client.rpc("delete_quiz_group", { group_id: a.id, expected_fingerprint: input.fingerprint, confirmation: "ELIMINA" })).error).not.toBeNull();
  };
  try {
    client = fixture.client(); await denied(401);
    for (const [role, status, verified] of [["student", "approved", true], ["student", "pending", true], ["student", "rejected", true], ["student", "suspended", true], ["admin", "pending", true], ["admin", "rejected", true], ["admin", "suspended", true], ["admin", "pending", false]] as const) {
      const identity = await fixture.identity(role, status, verified); client = fixture.client();
      if (verified) await client.auth.signInWithPassword(identity);
      else { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [identity.id]); await client.auth.signInWithPassword(identity); await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [identity.id]); }
      await denied(403);
    }
  } finally { client = original; }
  expect(await snapshot(a.id)).not.toBeNull();
});
it("validates identity, confirmation, origin, bounds and strict input; repeated deletion conflicts safely", async () => {
  const a = await group(), input = await body(a.id);
  expect((await request("invalid", input)).status).toBe(400);
  expect((await request(randomUUID(), input)).status).toBe(409);
  expect((await request(a.id, { ...input, confirmation: "elimina" })).status).toBe(400);
  expect((await request(a.id, { ...input, attemptCount: 0 })).status).toBe(400);
  expect((await request(a.id, input, "http://evil.invalid")).status).toBe(403);
  expect((await request(a.id, { ...input, confirmation: "x".repeat(17000) })).status).toBe(413);
  const previewResponse = await GET(new NextRequest("http://localhost"), { params: Promise.resolve({ id: a.id }) });
  expect(previewResponse.headers.get("cache-control")).toBe("private, no-store");
  expect((await request(a.id, input)).status).toBe(200);
  expect((await request(a.id, input)).status).toBe(409);
});
it("rejects stale dependency edits and new histories even when edition timestamp is unchanged", async () => {
  const a = await group(true), input = await body(a.id), version = (await getEditionLifecycle(a.id)).updated_at;
  await saveHistory(a.id, a.revision, admin.id);
  expect((await getEditionLifecycle(a.id)).updated_at).toBe(version);
  await expect(deleteGroup(a.id, input)).rejects.toMatchObject({ status: 409 });
  const fresh = await body(a.id);
  await fixture.db.query("update quiz_editions set display_name='Nuovo nome' where id=$1", [a.id]);
  await expect(deleteGroup(a.id, fresh)).rejects.toMatchObject({ status: 409 });
});
it("serializes a concurrent child writer and rejects the old preview after its commit", async () => {
  const a = await group(), input = await body(a.id);
  await fixture.db.query("begin");
  try {
    await fixture.db.query("update revision_questions set prompt='Modifica concorrente' where revision_id=$1", [a.revision]);
    const deletion = deleteGroup(a.id, input);
    // Observe an actual lock wait instead of assuming scheduling from a sleep.
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      await fixture.db.query("select pg_stat_clear_snapshot()");
      waiting = (await fixture.db.query("select exists(select 1 from pg_stat_activity where wait_event_type='Lock' and query like '%delete_quiz_group%') waiting")).rows[0].waiting;
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true); await fixture.db.query("commit");
    await expect(deletion).rejects.toMatchObject({ status: 409 });
    expect(await snapshot(a.id)).not.toBeNull();
  } finally { await fixture.db.query("rollback"); }
});
it("rolls back every preceding deletion and copy detachment after a late database failure", async () => {
  const a = await group(true); await saveHistory(a.id, a.revision, admin.id);
  const lifecycle = await getEditionLifecycle(a.id);
  const copied = await manageEdition(a.id, { operation: "copy", version: lifecycle.updated_at, activeRevisionId: lifecycle.active_revision_id, number: 2, title: "Copia conservata" });
  const copy = await getDraftPreview(copied.id), copyState = await snapshot(copy.editionId);
  const state = await snapshot(a.id), input = await body(a.id);
  await fixture.db.query("begin");
  try {
    await fixture.db.query(`create function private.pm304_fail() returns trigger language plpgsql as $$begin if OLD.id='${a.id}'::uuid then raise exception 'synthetic late failure'; end if; return OLD; end;$$; create trigger pm304_fail before delete on quiz_editions for each row execute function private.pm304_fail()`);
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" })]);
    await fixture.db.query("set local role authenticated");
    await fixture.db.query("savepoint deletion");
    await expect(fixture.db.query("select public.delete_quiz_group($1,$2,'ELIMINA')", [a.id, input.fingerprint])).rejects.toMatchObject({ code: "P0001" });
    await fixture.db.query("rollback to savepoint deletion"); await fixture.db.query("reset role");
    expect(await snapshot(a.id)).toEqual(state);
    expect(await snapshot(copy.editionId)).toEqual(copyState);
  } finally { await fixture.db.query("rollback"); }
});
it("client-controlled deletion context cannot bypass immutable published guards", async () => {
  const a = await group(true);
  await fixture.db.query("begin");
  try {
    await fixture.db.query("select set_config('request.jwt.claims',$1,true),set_config('app.deleting_group',$2,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" }), a.id]);
    await fixture.db.query("set local role authenticated");
    await expect(fixture.db.query("delete from revision_answer_keys where revision_id=$1", [a.revision])).rejects.toMatchObject({ code: "23514" });
  } finally { await fixture.db.query("rollback"); }
});
it("previously issued deleted tokens fail with safe Italian feedback; unrelated tokens still grade", async () => {
  const a = await group(true), b = await group(true, a.document.quiz.slug, 2), session = newAnonymousSession();
  const attempt = await startAttempt(fixture.client(), { editionId: a.id, filters: {} }, session), other = await startAttempt(fixture.client(), { editionId: b.id, filters: {} }, session);
  const answers = (x: typeof attempt) => x.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? q.options![0].id : "risposta" }));
  await deleteGroup(a.id, await body(a.id));
  await expect(startAttempt(fixture.client(), { editionId: a.id, filters: {} }, session)).rejects.toMatchObject({ status: 404 });
  await expect(submitAttempt({ envelope: attempt.envelope, answers: answers(attempt) }, session)).rejects.toMatchObject({ status: 410, message: "Il gruppo selezionato non è disponibile. Scegli un test dal catalogo." });
  expect((await submitAttempt({ envelope: other.envelope, answers: answers(other) }, session)).total).toBe(other.questions.length);
});

it("rejects cross-group fingerprints and serializes two competing deletions", async () => {
  const a = await group(), b = await group(false, a.document.quiz.slug, 2);
  const input = await body(a.id), retained = await snapshot(b.id);
  await expect(deleteGroup(b.id, input)).rejects.toMatchObject({ status: 409 });
  const outcomes = await Promise.allSettled([deleteGroup(a.id, input), deleteGroup(a.id, input)]);
  expect(outcomes.filter(x => x.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.filter(x => x.status === "rejected")).toMatchObject([{ reason: { status: 409 } }]);
  expect(await snapshot(b.id)).toEqual(retained);
});

it("locks only target dependencies while sibling writes and snapshot grading remain available", async () => {
  const a = await group(true), b = await group(true, a.document.quiz.slug, 2), input = await body(a.id);
  const session = newAnonymousSession(), guest = fixture.client();
  const existing = await startAttempt(guest, { editionId: a.id, filters: {} }, session);
  const answers = (attempt: typeof existing) => attempt.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? q.options![0].id : "risposta" }));
  const sibling = await getEditionLifecycle(b.id);
  await fixture.db.query("begin");
  try {
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" })]);
    await fixture.db.query("set local role authenticated");
    await fixture.db.query("select public.delete_quiz_group($1,$2,'ELIMINA')", [a.id, input.fingerprint]);
    // Deletion remains uncommitted, so these other connections exercise locks.
    await manageEdition(b.id, { operation: "rename", version: sibling.updated_at, activeRevisionId: sibling.active_revision_id, title: "Gruppo conservato" });
    const concurrent = await startAttempt(guest, { editionId: a.id, filters: {} }, session);
    expect(JSON.stringify(concurrent)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    expect((await submitAttempt({ envelope: existing.envelope, answers: answers(existing) }, session)).total).toBe(existing.questions.length);
    await fixture.db.query("commit");
    await expect(submitAttempt({ envelope: concurrent.envelope, answers: answers(concurrent) }, session)).rejects.toMatchObject({ status: 410 });
    await expect(startAttempt(guest, { editionId: a.id, filters: {} }, session)).rejects.toMatchObject({ status: 404 });
    expect((await getEditionLifecycle(b.id)).display_name).toBe("Gruppo conservato");
  } finally { await fixture.db.query("rollback"); await fixture.db.query("reset role"); }
}, 15000);

it("serializes competing publication and correction behind deletion without resurrecting records", async () => {
  const a = await group(true);
  const saved = await saveImport(JSON.stringify(a.document), "draft-revision", "paste");
  if (!saved.success) throw Error("Synthetic revision import failed");
  const draft = await getDraftPreview(saved.id), input = await body(a.id);
  await fixture.db.query("begin");
  const pending: Promise<unknown>[] = [];
  try {
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" })]);
    await fixture.db.query("set local role authenticated");
    await fixture.db.query("select public.delete_quiz_group($1,$2,'ELIMINA')", [a.id, input.fingerprint]);
    await fixture.db.query("reset role");
    // Capture rejections immediately, even if a check fails before awaiting them.
    pending.push(publishDraft(saved.id, { version: draft.version, activeRevisionId: draft.activeRevisionId }).then(() => null, error => error));
    pending.push(createCorrection(a.revision, {}).then(() => null, error => error));
    let waiting = 0;
    for (let i = 0; i < 150 && waiting < 2; i++) {
      await fixture.db.query("select pg_stat_clear_snapshot()");
      waiting = Number((await fixture.db.query("select count(*) from pg_stat_activity where wait_event_type='Lock' and (query like '%publish_quiz_draft%' or query like '%create_quiz_correction%')")).rows[0].count);
      if (waiting < 2) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(2);
    await fixture.db.query("commit");
    for (const result of await Promise.all(pending)) expect(result).toMatchObject({ status: 409 });
    expect(await snapshot(a.id)).toBeNull();
  } finally { await fixture.db.query("rollback"); await fixture.db.query("reset role"); await Promise.all(pending); }
}, 15000);

it("blocks a concurrent saved-attempt FK insertion until deletion commits and then rejects it atomically", async () => {
  const a = await group(true), input = await body(a.id), attemptId = randomUUID();
  const writer = new Client({ connectionString: process.env.TEST_DATABASE_URL, ssl: false });
  await writer.connect();
  let insertion: Promise<unknown> | undefined;
  await fixture.db.query("begin");
  try {
    await fixture.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id, role: "authenticated" })]);
    await fixture.db.query("set local role authenticated");
    await fixture.db.query("select public.delete_quiz_group($1,$2,'ELIMINA')", [a.id, input.fingerprint]);
    await fixture.db.query("reset role");
    insertion = writer.query("insert into attempts(id,user_id,edition_id,revision_id,item_count,correct_count) values($1,$2,$3,$4,1,1)", [attemptId, admin.id, a.id, a.revision]).then(() => null, error => error);
    let waiting = false;
    for (let i = 0; i < 100 && !waiting; i++) {
      await fixture.db.query("select pg_stat_clear_snapshot()");
      waiting = (await fixture.db.query("select exists(select 1 from pg_stat_activity where wait_event_type='Lock' and query like 'insert into attempts(id,%') waiting")).rows[0].waiting;
      if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(waiting).toBe(true); await fixture.db.query("commit");
    expect(await insertion).toMatchObject({ code: "23503" });
    expect((await fixture.db.query("select id from attempts where id=$1", [attemptId])).rows).toEqual([]);
  } finally { await fixture.db.query("rollback"); await fixture.db.query("reset role"); await insertion; await writer.end(); }
}, 15000);
