import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { openDisposable } from "../../scripts/question-storage/tool";
import { transitionHistory } from "../fixtures/question-storage-history-transition";
import { fixture, identity, call, content, generation, certify, certCall, publishInput, batch,
  attestation, management, manage } from "../fixtures/question-storage-lifecycle";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { persistAttempt } from "@/lib/attempts/persistence";
import { newAnonymousSession } from "@/lib/attempts/envelope";

// One tiny, committed lifecycle history; no volume/build/browser campaign.
let f: Awaited<ReturnType<typeof openAdminAuthFixture>>;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const service = () => createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } });

beforeAll(async () => {
  if (process.env.SQS08C_HISTORY !== "1") throw Error("Use the exact phased disposable runner selector.");
  // Recheck Docker project/bindings, synthetic marker and database owner before
  // the explicit synthetic FK transition; never accept an arbitrary endpoint.
  const checked = await openDisposable(process.env.TEST_DATABASE_URL!, process.env.SQS08C_PROJECT!);
  await checked.end();
  f = await openAdminAuthFixture();
  await transitionHistory(f.db);
  await f.db.query("set statement_timeout='60s'");
  await f.db.query("set lock_timeout='5s'");
}, 30000);
afterAll(async () => { await f?.db.end(); }); // Runner destroys its entire owned synthetic stack.

async function snapshot(revisionId: string) {
  // Hash assertions keep protected content out of failure output. Every field
  // of earlier headers, keys, memberships and certified derived rows is covered.
  const rows = [];
  for (const table of ["public.edition_revisions", "private.revision_storage", "private.revision_summaries",
    "private.revision_inventory", "private.revision_slot_counts", "private.revision_filter_definitions", "private.revision_filter_values",
    "private.revision_validation", "private.certification_progress", "private.publication_receipts"]) {
    const key = table === "public.edition_revisions" ? "id" : "revision_id";
    rows.push((await f.db.query(`select to_jsonb(t) row from ${table} t where ${key}=$1 order by to_jsonb(t)::text collate "C"`, [revisionId])).rows);
  }
  rows.push((await f.db.query(`select to_jsonb(m) membership,to_jsonb(v) version,to_jsonb(k) key
    from private.revision_question_memberships m join private.question_versions v using(version_id)
    join private.question_version_keys k using(version_id) where m.revision_id=$1 order by m.position`, [revisionId])).rows);
  return hash(rows);
}
async function login(user: { email: string; password: string }) {
  const client = f.client();
  expect((await client.auth.signInWithPassword(user)).error).toBeNull();
  return client;
}

it("preserves twenty successive native publications, shared versions, certification and genuine synthetic history through recovery", async () => {
  const student = await f.identity("student"), learner = await login(student);
  const stranger = await login(await f.identity("student"));
  await identity(f.db);
  let target = await fixture(f.db);
  const firstRevision = target.revisionId;
  const published: Array<{ id: string; fingerprint: string; textVersion: string; choiceVersion: string }> = [];
  const saved: Array<Awaited<ReturnType<typeof saveCurrent>>> = [];

  async function saveCurrent(answer: string) {
    const session = newAnonymousSession();
    const attempt = await startAttempt(learner, { editionId: target.groupId, filters: {}, attemptSize: "all" }, session, student.id);
    const input = { envelope: attempt.envelope, answers: attempt.questions.map(q => ({ questionId: q.id,
      answer: q.type === "multiple-choice" ? "a" : `  ${answer.toLocaleUpperCase("it-IT")}  ` })) };
    expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash/);
    expect(JSON.stringify(attempt)).not.toContain(answer);
    const grade = await submitAttempt(input, session, service);
    expect(grade).toMatchObject({ total: 2, correct: 2, percentage: 100 });
    if (answer !== "sono andata") {
      const originalAnswers = { ...input, answers: input.answers.map(a => ({ ...a,
        answer: a.questionId === "accordo-1" ? "sono andata" : a.answer })) };
      expect(await submitAttempt(originalAnswers, session, service)).toMatchObject({ total: 2, correct: 1, percentage: 50 });
    }
    const result = await submitAttempt(input, session, service, (c, r) => persistAttempt(c, r, async () => learner, service));
    expect(result.persistence).toBe("saved");
    const detail = await learner.rpc("get_my_attempt", { target_id: attempt.attemptId });
    expect(detail.error).toBeNull(); expect(detail.data.correct_count).toBe(2);
    const stored = async () => hash((await f.db.query(`select to_jsonb(a) attempt,to_jsonb(b) answer from public.attempts a
      join public.attempt_answers b on b.attempt_id=a.id where a.id=$1 order by b.position`, [attempt.attemptId])).rows);
    return { attempt, input, session, grade, detailHash: hash(detail.data), stored, storedHash: await stored() };
  }
  async function preserved() {
    for (const old of published) expect(await snapshot(old.id)).toBe(old.fingerprint);
    for (const old of saved) {
      const own = await learner.rpc("get_my_attempt", { target_id: old.attempt.attemptId });
      expect(own.error).toBeNull(); expect(hash(own.data)).toBe(old.detailHash);
      expect(await old.stored()).toBe(old.storedHash);
      expect(hash(await submitAttempt(old.input, old.session, service))).toBe(hash(old.grade));
    }
  }

  for (let number = 1; number <= 20; number++) {
    if (number > 1) {
      const previousId = target.revisionId, sourceId = number === 20 ? firstRevision : previousId;
      const intent = { groupId: target.groupId, sourceId, activeRevisionId: previousId,
        operationId: randomUUID(), ...(number === 20 ? { recovery: true } : {}) };
      const fork = await call(f.db, "begin", intent);
      expect((await call(f.db, "begin", intent)).revisionId).toBe(fork.revisionId);
      target = { ...target, revisionId: fork.revisionId, activeRevisionId: previousId };
      if (number === 5) {
        await expect(certCall(f.db, "begin", { revisionId: target.revisionId,
          generation: Number(await generation(f.db, target.revisionId)), activeRevisionId: previousId })).rejects.toMatchObject({ code: "40001" });
      }
      let step = 0, complete = false, interrupted = false;
      for (let pages = 0; pages < 10; pages++) {
        const request = { revisionId: target.revisionId, step, limit: 1 };
        if (number === 5 && !interrupted && (await content(f.db, target.revisionId)).length === 1) {
          const before = hash(await content(f.db, target.revisionId));
          await f.db.query("begin");
          try { await call(f.db, "copy", request); } finally { await f.db.query("rollback"); }
          expect(hash(await content(f.db, target.revisionId))).toBe(before);
          // Reconnect after committed progress; replay must not duplicate rows.
          await f.db.end(); f.db = await openDisposable(process.env.TEST_DATABASE_URL!, process.env.SQS08C_PROJECT!);
          await identity(f.db);
          expect((await call(f.db, "copy", { ...request, step: step - 1 })).replayed).toBe(true);
          interrupted = true;
        }
        const page = await call(f.db, "copy", request); step = page.step;
        if (page.state === "complete") { complete = true; break; }
      }
      expect(complete).toBe(true);
      if (number === 5) expect(interrupted).toBe(true);
      target.generation = Number(await generation(f.db, target.revisionId));
      const header = (await f.db.query("select number,source_revision_id from public.edition_revisions where id=$1", [target.revisionId])).rows[0];
      expect(header).toEqual({ number, source_revision_id: sourceId });
      expect((await f.db.query("select source_revision_id from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0].source_revision_id).toBe(sourceId);
      if (number < 20) {
        const oldProof = number === 10 ? { ...publishInput(target) } : null;
        if (oldProof) expect(await certify(f.db, target)).toBe("complete");
        const text = (await content(f.db, target.revisionId)).find(q => q.document.type === "text-input")!;
        const input = batch(target, [{ id: text.question_id, expectedVersion: text.version_id, question: {
          ...text.document, acceptedAnswers: [`risposta sintetica ${number}`], explanation: `Spiegazione sintetica ${number}.`,
        } }], { action: "edit", activeRevisionId: previousId });
        const result = await call(f.db, "apply", input); target.generation = result.generation;
        expect((await call(f.db, "apply", input)).replayed).toBe(true);
        if (oldProof) {
          await expect(certCall(f.db, "publish", oldProof)).rejects.toMatchObject({ code: "40001" });
          expect((await f.db.query("select state,verified_digest from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0]).toEqual({ state: "copying", verified_digest: null });
        }
      }
    }

    if (number === 2) await expect(certCall(f.db, "publish", publishInput(target))).rejects.toMatchObject({ code: "40001" });
    if (number === 12) {
      await identity(f.db, student.id);
      try { await expect(certCall(f.db, "publish", publishInput(target))).rejects.toMatchObject({ code: "42501" }); }
      finally { await identity(f.db); }
    }
    if (number === 8) {
      await certCall(f.db, "begin", { revisionId: target.revisionId, generation: target.generation, activeRevisionId: target.activeRevisionId });
      const proof = await attestation(f.db, target, 1);
      await f.db.query("begin");
      try { await certCall(f.db, "attest", proof); } finally { await f.db.query("rollback"); }
      expect((await certCall(f.db, "page", { revisionId: target.revisionId, generation: target.generation, limit: 1 })).step).toBe(proof.step);
      await certCall(f.db, "attest", proof);
      expect((await certCall(f.db, "attest", proof)).replayed).toBe(true);
    }
    expect(await certify(f.db, target)).toBe("complete");
    expect((await f.db.query(`select complete,question_count::int,selected_all_count::int,generation::text from private.revision_summaries where revision_id=$1`, [target.revisionId])).rows[0])
      .toEqual({ complete: true, question_count: 2, selected_all_count: 2, generation: String(target.generation) });
    if (number === 15) {
      const before = await snapshot(target.revisionId);
      await f.db.query("begin");
      try { await certCall(f.db, "publish", publishInput(target)); } finally { await f.db.query("rollback"); }
      expect(await snapshot(target.revisionId)).toBe(before);
      expect((await f.db.query("select active_revision_id from public.quiz_editions where id=$1", [target.groupId])).rows[0].active_revision_id).toBe(target.activeRevisionId);
    }
    await certCall(f.db, "publish", publishInput(target));
    const items = await content(f.db, target.revisionId);
    const choiceVersion = items.find(q => q.document.type === "multiple-choice")!.version_id;
    const textVersion = items.find(q => q.document.type === "text-input")!.version_id;
    if (published.length) expect(choiceVersion).toBe(published[0].choiceVersion);
    if (number === 20) expect(textVersion).toBe(published[0].textVersion);
    else expect(published.some(p => p.textVersion === textVersion)).toBe(false);
    published.push({ id: target.revisionId, fingerprint: await snapshot(target.revisionId), choiceVersion, textVersion });
    if ([1, 10, 19, 20].includes(number)) saved.push(await saveCurrent(number === 1 || number === 20 ? "sono andata" : `risposta sintetica ${number}`));
    await preserved();
  }

  expect(new Set(published.map(p => p.id)).size).toBe(20);
  const counts = (await f.db.query(`select
    (select count(*)::int from public.edition_revisions where edition_id=$1 and status='published') revisions,
    (select count(*)::int from private.question_versions where edition_id=$1) versions,
    (select count(*)::int from private.question_version_keys where edition_id=$1) keys,
    (select count(*)::int from private.revision_question_memberships where edition_id=$1) memberships,
    (select count(*)::int from private.draft_copy_jobs where edition_id=$1 and source_revision_id is not null and state='complete') forks,
    (select count(*)::int from private.publication_receipts where revision_id=any($2::uuid[])) receipts,
    (select count(*)::int from public.revision_questions where revision_id=any($2::uuid[])) legacy`, [target.groupId, published.map(p => p.id)])).rows[0];
  expect(counts).toEqual({ revisions: 20, versions: 20, keys: 20, memberships: 40, forks: 19, receipts: 20, legacy: 0 });
  const sameUser = await login(student);
  for (const old of saved) {
    const own = await sameUser.rpc("get_my_attempt", { target_id: old.attempt.attemptId });
    expect(own.error).toBeNull(); expect(hash(own.data)).toBe(old.detailHash);
    expect((await stranger.rpc("get_my_attempt", { target_id: old.attempt.attemptId })).data).toBeNull();
    expect((await stranger.from("attempt_answers").select("*").eq("attempt_id", old.attempt.attemptId)).data).toEqual([]);
  }
  await identity(f.db);
  await manage(f.db, await management(f.db, target.groupId, "unpublish"));
  await expect(startAttempt(f.client(), { editionId: target.groupId, filters: {} }, newAnonymousSession())).rejects.toMatchObject({ status: 404 });
  await preserved();
  for (const role of ["anon", "authenticated", "service_role"]) {
    await f.db.query("begin");
    try {
      await f.db.query(`set local role ${role}`);
      await expect(f.db.query("select * from private.question_version_keys")).rejects.toMatchObject({ code: "42501" });
    } finally { await f.db.query("rollback"); }
  }
}, 60000);
