import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { certify as legacyCertify } from "../../scripts/question-storage/tool";
import { historicalFixture, save } from "../fixtures/question-storage-history";
import { published, identity, call, content, generation, certify, certCall, publishInput, batch, management, manage, remove } from "../fixtures/question-storage-lifecycle";
import { transitionHistory, historyConstraints, historySnapshot } from "../fixtures/question-storage-history-transition";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { persistAttempt } from "@/lib/attempts/persistence";
import { newAnonymousSession } from "@/lib/attempts/envelope";

let f: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let native: Awaited<ReturnType<typeof published>>;
let student: Awaited<ReturnType<typeof f.identity>>;
let learner: ReturnType<typeof f.client>;
const service = () => createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
async function login(user = student) {
  const client = f.client();
  expect((await client.auth.signInWithPassword(user)).error).toBeNull();
  return client;
}
async function saveNative(mode: "complete" | "partial" | "blank" = "complete", group = native.groupId) {
  const session = newAnonymousSession();
  const attempt = await startAttempt(learner, { editionId: group, filters: {}, attemptSize: "all" }, session, student.id);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash/);
  const input = { envelope: attempt.envelope, answers: attempt.questions.map(q => ({ questionId: q.id,
    answer: mode === "blank" || (mode === "partial" && q.type === "text-input") ? " \t\u00a0\ufeff " : q.type === "multiple-choice" ? "a" : "  SONO  ANDATA  " })) };
  const deliver = () => submitAttempt(input, session, service, (context, result) => persistAttempt(context, result, async () => learner, service));
  const result = await deliver();
  expect(result.persistence).toBe("saved"); // Never let lifecycle assertions pass on a failed save.
  return { attempt, input, session, deliver, result };
}
async function denied(sql: string, values: unknown[] = [], code = "23514") {
  await f.db.query("savepoint expected_denial");
  try { await expect(f.db.query(sql, values)).rejects.toMatchObject({ code }); }
  finally { await f.db.query("rollback to savepoint expected_denial"); await f.db.query("release savepoint expected_denial"); }
}
beforeAll(async () => {
  if (process.env.SQS08C_HISTORY !== "1") throw Error("Use the reviewed S-QS-08C runner opt-in.");
  f = await openAdminAuthFixture(); student = await f.identity("student"); learner = await login();
}, 30000);
afterAll(async () => { await f?.db.end(); }); // The runner owns all synthetic records/identities.

it("keeps fresh replay dormant and rejects missing historical memberships without changing rows or constraints", async () => {
  expect((await historyConstraints(f.db)).some(c => c.target.endsWith("revision_questions"))).toBe(true);
  await f.db.query("begin");
  try {
    // Deliberately unbackfilled legacy fixture, rolled back without touching seed history.
    const missing = await historicalFixture(f.db); await save(f.db, missing.edition, missing.revision, student.id);
    const before = await historySnapshot(f.db), constraints = await historyConstraints(f.db);
    await denied("select private.qs_transition_history_references()");
    expect(await historySnapshot(f.db)).toEqual(before); expect(await historyConstraints(f.db)).toEqual(constraints);
  } finally { await f.db.query("rollback"); }
});

it("rolls back validated FK retirement atomically on the CLI-migrated populated database", async () => {
  const before = await historySnapshot(f.db), constraints = await historyConstraints(f.db);
  await f.db.query("begin");
  try {
    await transitionHistory(f.db);
    expect((await historyConstraints(f.db)).find(c => c.conname === "attempt_answers_membership_fk")?.convalidated).toBe(true);
    expect((await historyConstraints(f.db)).some(c => c.target.endsWith("revision_questions"))).toBe(false);
  } finally { await f.db.query("rollback"); }
  expect(await historySnapshot(f.db)).toEqual(before); expect(await historyConstraints(f.db)).toEqual(constraints);
});

it("validates the membership FK before retiring the legacy FK with all existing history/content/security exact", async () => {
  expect((await legacyCertify(f.db)).equivalent).toBe(true);
  const before = await historySnapshot(f.db);
  await transitionHistory(f.db); await transitionHistory(f.db);
  expect(await historySnapshot(f.db)).toEqual(before);
  const constraints = await historyConstraints(f.db);
  expect(constraints).toHaveLength(2);
  expect(constraints.find(c => c.conname === "attempt_answers_membership_fk")).toMatchObject({ convalidated: true, target: "private.revision_question_memberships" });
  expect(constraints.some(c => c.target.endsWith("revision_questions"))).toBe(false);
  await identity(f.db); native = await published(f.db);
  await f.db.query("update public.quizzes set slug='history-transition-native' where id=(select quiz_id from public.quiz_editions where id=$1)", [native.groupId]);
}, 60000);

it("saves real server-scored native complete/partial/blank results, exact replay and concurrent delivery without legacy mirrors", async () => {
  expect((await f.db.query("select count(*)::int n from public.revision_questions where revision_id=$1", [native.revisionId])).rows[0].n).toBe(0);
  for (const mode of ["complete", "partial", "blank"] as const) {
    const saved = await saveNative(mode);
    expect(saved.result).toMatchObject({ total: 2, correct: mode === "complete" ? 2 : mode === "partial" ? 1 : 0, persistence: "saved" });
    const [a, b] = await Promise.all([saved.deliver(), saved.deliver()]); expect(a).toEqual(saved.result); expect(b).toEqual(saved.result);
    const rows = (await f.db.query("select question_id,response,is_correct,option_order from public.attempt_answers where attempt_id=$1 order by position", [saved.attempt.attemptId])).rows;
    expect(rows.map(r => [r.question_id, r.response])).toEqual(saved.input.answers.map(a => [a.questionId, a.answer]));
    expect((await f.db.query("select user_id,revision_id,item_count,correct_count from public.attempts where id=$1", [saved.attempt.attemptId])).rows[0]).toMatchObject({ user_id: student.id, revision_id: native.revisionId, item_count: 2, correct_count: saved.result.correct });
    const conflict = { ...saved.input, answers: saved.input.answers.map(a => ({ ...a, answer: "" })) };
    if (mode !== "blank") expect((await submitAttempt(conflict, saved.session, service, (c, r) => persistAttempt(c, r, async () => learner, service))).persistence).toBe("conflict");
  }
});

it("retrieves native and existing legacy results across real authenticated sessions and denies another approved owner", async () => {
  const saved = await saveNative(), second = await login();
  const own = await second.rpc("get_my_attempt", { target_id: saved.attempt.attemptId });
  expect(own.error).toBeNull(); expect(own.data.correct_count).toBe(2);
  expect(own.data.items.map((r: { answer: string }) => r.answer)).toEqual(saved.input.answers.map(r => r.answer));
  expect((await second.from("attempts").select("id").eq("id", saved.attempt.attemptId)).data).toHaveLength(1);
  const other = await login(await f.identity("student"));
  expect((await other.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).data).toBeNull();
  expect((await other.from("attempt_answers").select("*").eq("attempt_id", saved.attempt.attemptId)).data).toEqual([]);
  await f.db.query("begin");
  try {
    await f.db.query("set local role authenticated");
    await f.db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ role: "authenticated", sub: "10000000-0000-4000-8000-000000000002" })]);
    const old = (await f.db.query("select public.get_my_attempt(id) result from public.attempts order by id limit 1")).rows[0].result;
    expect(old.items).toHaveLength(old.item_count);
  } finally { await f.db.query("rollback"); }
});

it("keeps saved grades and old guest corrections pinned after new keys, recovery, withdrawal and archive", async () => {
  const saved = await saveNative(), before = (await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).data;
  const guestSession = newAnonymousSession(), guest = await startAttempt(f.client(), { editionId: native.groupId, filters: {} }, guestSession);
  await identity(f.db);
  const fork = await call(f.db, "begin", { groupId: native.groupId, sourceId: native.revisionId, activeRevisionId: native.revisionId, operationId: randomUUID() });
  let step = 0;
  for (let n = 0; n < 10; n++) { const p = await call(f.db, "copy", { revisionId: fork.revisionId, step, limit: 2 }); step = p.step; if (p.state === "complete") break; }
  const target = { groupId: native.groupId, revisionId: fork.revisionId as string, generation: Number(await generation(f.db, fork.revisionId)), activeRevisionId: native.revisionId as string | null };
  const text = (await content(f.db, target.revisionId)).find(r => r.document.type === "text-input")!;
  target.generation = (await call(f.db, "apply", batch(target, [{ id: text.question_id, expectedVersion: text.version_id, question: { ...text.document, acceptedAnswers: ["correzione successiva"] } }], { action: "edit", activeRevisionId: native.revisionId }))).generation;
  expect(await certify(f.db, target)).toBe("complete"); await certCall(f.db, "publish", publishInput(target));
  expect((await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).data).toEqual(before);
  expect((await saveNative()).result.correct).toBe(1);
  const gradedGuest = await submitAttempt({ envelope: guest.envelope, answers: guest.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? "a" : "sono andata" })) }, guestSession, service);
  expect(gradedGuest).toMatchObject({ correct: 2, total: 2 }); expect(gradedGuest.persistence).toBeUndefined();
  const recovery = await call(f.db, "begin", { groupId: native.groupId, sourceId: native.revisionId, activeRevisionId: target.revisionId, operationId: randomUUID(), recovery: true });
  let recoveryStep = 0;
  for (let n = 0; n < 10; n++) { const p = await call(f.db, "copy", { revisionId: recovery.revisionId, step: recoveryStep, limit: 2 }); recoveryStep = p.step; if (p.state === "complete") break; }
  const recovered = { groupId: native.groupId, revisionId: recovery.revisionId as string, generation: Number(await generation(f.db, recovery.revisionId)), activeRevisionId: target.revisionId as string | null };
  expect(await certify(f.db, recovered)).toBe("complete"); await certCall(f.db, "publish", publishInput(recovered));
  for (const action of ["unpublish", "archive"]) { await manage(f.db, await management(f.db, native.groupId, action)); expect((await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).data).toEqual(before); }
  // Keep one independently published native fixture for the HTTP/browser probe.
  const browser = await published(f.db);
  await f.db.query("update public.quizzes set slug='history-transition-browser' where id=(select quiz_id from public.quiz_editions where id=$1)", [browser.groupId]);
  native = browser;
});

it("enforces replacement references and immutable content without leaving partial attempts", async () => {
  await f.db.query("begin");
  try {
    const id = randomUUID();
    await f.db.query("insert into public.attempts(id,user_id,edition_id,revision_id,item_count,correct_count) values($1,$2,$3,$4,1,0)", [id, student.id, native.groupId, native.revisionId]);
    await denied("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values($1,$2,'missing',0,'',false)", [id, native.revisionId], "23503");
    await denied("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values($1,$2,'pronome-1',0,'',false)", [randomUUID(), native.revisionId], "23503");
    await denied("update private.revision_question_memberships set position=position+50 where revision_id=$1", [native.revisionId]);
    await denied("insert into private.revision_question_memberships select * from private.revision_question_memberships where revision_id=$1 limit 1", [native.revisionId]);
    await denied("update private.question_version_keys set explanation='alterata' where edition_id=$1", [native.groupId]);
    await denied("update private.question_versions set prompt='alterata' where edition_id=$1", [native.groupId]);
  } finally { await f.db.query("rollback"); }
});

it("preserves default-deny roles, live status/verification checks and rejects client-forged grades/identities", async () => {
  // Independent fixture permits rerunning this failure alone before other cases.
  await transitionHistory(f.db); await identity(f.db); const target = await published(f.db);
  try {
    const saved = await saveNative("complete", target.groupId);
    for (const status of ["pending", "rejected"]) {
      const client = await login(await f.identity("student", status));
      expect((await client.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).error?.code).toBe("42501");
      const result = await submitAttempt(saved.input, saved.session, service, (c, r) => persistAttempt(c, r, async () => client, service));
      expect(result.persistence).toBe("ineligible");
    }
    await f.db.query("update public.profiles set approval_status='suspended' where id=$1", [student.id]);
    expect((await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).error?.code).toBe("42501");
    expect((await saved.deliver()).persistence).toBe("ineligible");
    await f.db.query("update public.profiles set approval_status='approved' where id=$1", [student.id]);
    await expect(submitAttempt({ ...saved.input, score: 100, learnerId: randomUUID() }, saved.session, service)).rejects.toThrow();
    await expect(submitAttempt({ ...saved.input, envelope: saved.input.envelope + "x" }, saved.session, service)).rejects.toThrow();
    await expect(submitAttempt(saved.input, newAnonymousSession(), service)).rejects.toThrow();
    for (const change of ["update auth.users set email_confirmed_at=null where id=$1", "update public.profiles set role='admin' where id=$1"]) {
      await f.db.query(change, [student.id]);
      expect((await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).error?.code).toBe("42501");
      expect((await saved.deliver()).persistence).toBe("ineligible");
      await f.db.query("update auth.users set email_confirmed_at=now() where id=$1", [student.id]);
      await f.db.query("update public.profiles set role='student' where id=$1", [student.id]);
    }
    expect((await learner.rpc("get_my_attempt", { target_id: saved.attempt.attemptId })).data.correct_count).toBe(2);
  } finally {
    await f.db.query("update auth.users set email_confirmed_at=now() where id=$1", [student.id]);
    await f.db.query("update public.profiles set role='student',approval_status='approved' where id=$1", [student.id]);
    await identity(f.db); await remove(f.db, target.groupId);
  }
});

it("rejects API-role cutover, raw keys and direct writes while keeping guest practice unsaved", async () => {
  await f.db.query("begin");
  try {
    for (const role of ["anon", "authenticated", "service_role"]) {
      await f.db.query(`set local role ${role}`);
      await denied("select private.qs_transition_history_references()", [], "42501");
      await denied("select * from private.question_version_keys", [], "42501");
      await denied("delete from public.attempts", [], "42501");
      await f.db.query("reset role");
    }
  } finally { await f.db.query("rollback"); }
  const guestSession = newAnonymousSession();
  const group = (await f.db.query("select e.id from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where q.slug='history-transition-browser'")).rows[0].id;
  const guest = await startAttempt(f.client(), { editionId: group, filters: {} }, guestSession);
  const result = await submitAttempt({ envelope: guest.envelope, answers: guest.questions.map(q => ({ questionId: q.id, answer: "" })) }, guestSession, service, (c, r) => persistAttempt(c, r, async () => learner, service));
  expect(result).toMatchObject({ total: 2, correct: 0, persistence: "not-saved" });
  expect((await f.db.query("select id from public.attempts where id=$1", [guest.attemptId])).rows).toEqual([]);
});

it("erases only a synthetic learner's native history while immutable content and other results survive", async () => {
  const user = await f.identity("student"), client = await login(user), session = newAnonymousSession();
  const attempt = await startAttempt(client, { editionId: native.groupId, filters: {} }, session, user.id);
  const result = await submitAttempt({ envelope: attempt.envelope, answers: attempt.questions.map(q => ({ questionId: q.id, answer: "" })) }, session, service,
    (c, r) => persistAttempt(c, r, async () => client, service));
  expect(result.persistence).toBe("saved");
  const before = await content(f.db, native.revisionId);
  const unrelated = (await f.db.query("select to_jsonb(a) row from public.attempts a where user_id<>$1 order by id", [user.id])).rows;
  const requested = await service().rpc("begin_account_erasure", { target: user.id }); expect(requested.error).toBeNull();
  expect((await client.rpc("get_my_attempt", { target_id: attempt.attemptId })).error?.code).toBe("42501");
  expect((await service().auth.admin.deleteUser(user.id)).error).toBeNull();
  expect((await service().rpc("finish_account_erasure", { target: user.id, request_id: requested.data })).data).toBe(true);
  expect((await f.db.query("select * from public.attempt_answers where attempt_id=$1", [attempt.attemptId])).rows).toEqual([]);
  expect(await content(f.db, native.revisionId)).toEqual(before);
  expect((await f.db.query("select to_jsonb(a) row from public.attempts a where user_id<>$1 order by id", [user.id])).rows).toEqual(unrelated);
});

it("rolls back lock contention and cleans intended native group history without touching unrelated results", async () => {
  const other = new Client({ connectionString: process.env.TEST_DATABASE_URL, ssl: false }); await other.connect();
  const before = await historyConstraints(f.db);
  try {
    await other.query("begin"); await other.query("lock table public.revision_questions in row exclusive mode");
    await expect(transitionHistory(f.db)).rejects.toMatchObject({ code: "55P03" });
    expect(await historyConstraints(f.db)).toEqual(before);
  } finally { await other.query("rollback"); await other.end(); }
  await identity(f.db); const target = await published(f.db);
  const saved = await saveNative("complete", target.groupId);
  const unaffected = (await f.db.query("select to_jsonb(a) row from public.attempts a where edition_id<>$1 order by id", [target.groupId])).rows;
  await remove(f.db, target.groupId);
  expect((await f.db.query("select * from public.attempt_answers where attempt_id=$1", [saved.attempt.attemptId])).rows).toEqual([]);
  expect((await f.db.query("select to_jsonb(a) row from public.attempts a where edition_id<>$1 order by id", [target.groupId])).rows).toEqual(unaffected);
}, 15000);
