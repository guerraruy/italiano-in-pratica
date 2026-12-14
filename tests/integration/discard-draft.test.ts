import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { denied } from "../fixtures/question-storage";
import { admin, question } from "../fixtures/question-storage-imports";
import { batch, call, certCall, certify, connect, content, finishCopy, identity, published, publishInput } from "../fixtures/question-storage-lifecycle";
import { basicQuiz } from "../fixtures/import-schema";
import { fixture } from "../fixtures/question-storage-backfill";
import { save } from "../fixtures/question-storage-history";

let db: Client;
const learner = "10000000-0000-4000-8000-000000000002";
const discard = "select public.discard_quiz_draft($1,$2,$3,$4,$5) id";
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db?.end(); });
beforeEach(async () => {
  await db.query("begin");
  await db.query("update private.admin_transport_gate set enabled=true");
  await identity(db);
});
afterEach(async () => { await db.query("rollback"); });

async function preview(group: string, draft: string) {
  const { rows } = await db.query("select public.preview_draft_discard($1,$2) p", [group, draft]);
  return rows[0].p;
}
async function service() {
  await db.query(`set local role service_role; set local request.jwt.claims='{"role":"service_role"}'`);
}
async function owner() {
  await db.query("reset role");
  await identity(db);
}
async function fork() {
  const live = await published(db);
  const input = { groupId: live.groupId, operationId: randomUUID(), activeRevisionId: live.revisionId, sourceId: live.revisionId };
  const started = await call(db, "begin", input);
  const draft = await finishCopy(db, { ...started, groupId: live.groupId });
  return { live, input, draft: { ...draft, activeRevisionId: live.revisionId } };
}

it("preserves the published legacy snapshot, group, learner answers and unrelated drafts", async () => {
  const f = await fixture(db);
  const unrelated = await fixture(db);
  const saved = await save(db, f.edition, f.revision, learner);
  const state = async () => (await db.query(`select to_jsonb(e),to_jsonb(p) publication,to_jsonb(a) attempt,
    (select jsonb_agg(x order by position) from attempt_answers x where attempt_id=a.id) answers,
    (select jsonb_agg(k order by question_id) from revision_answer_keys k where revision_id=p.id) keys,
    (select jsonb_agg(q order by position) from revision_questions q where revision_id=p.id) questions
    from quiz_editions e join edition_revisions p on p.id=e.active_revision_id join attempts a on a.revision_id=p.id
    where a.id=$1`, [saved.id])).rows;
  const before = await state();
  expect(before[0].answers).toHaveLength(2);
  const p = await preview(f.edition, f.draft);
  expect(p).toMatchObject({ count: 2, number: 2, changes: { added: 0, modified: 0, removed: 0 } });
  const args = [admin, f.edition, f.draft, f.revision, p.version];
  await service();
  expect((await db.query(discard, args)).rows[0].id).toBe(f.draft);
  await denied(db, discard, args, "40001");
  await owner();
  expect(await state()).toEqual(before);
  expect((await preview(unrelated.edition, unrelated.draft)).count).toBe(2);
  expect((await db.query("select * from revision_answer_keys where revision_id=$1", [f.draft])).rowCount).toBe(0);
});

it("rejects unauthorized users, forged IDs, an inactive group and changed legacy keys", async () => {
  const f = await fixture(db), other = await fixture(db), inactive = await fixture(db, false);
  const p = await preview(f.edition, f.draft);
  const args = [admin, f.edition, f.draft, f.revision, p.version];
  await denied(db, "select public.preview_draft_discard($1,$2)", [inactive.edition, inactive.draft], "40001");
  await identity(db, learner);
  await denied(db, "select public.preview_draft_discard($1,$2)", [f.edition, f.draft], "42501");
  for (const role of ["anon", "authenticated"]) {
    await db.query(`set local role ${role}`);
    await denied(db, discard, args, "42501");
    await db.query("reset role");
  }
  await service();
  await denied(db, discard, [learner, ...args.slice(1)], "42501");
  await denied(db, discard, [admin, other.edition, ...args.slice(2)], "P0002");
  await denied(db, discard, [admin, f.edition, f.revision, f.revision, p.version], "40001");
  await denied(db, discard, [admin, f.edition, f.draft, other.revision, p.version], "40001");
  await owner();
  await db.query("update revision_answer_keys set explanation='Modifica' where revision_id=$1", [f.draft]);
  expect((await preview(f.edition, f.draft)).changes.modified).toBe(2);
  await service();
  await denied(db, discard, args, "40001");
});

it("rejects stale generations, preserves shared versions and blocks old forks and batches after replacement", async () => {
  const { live, draft, input } = await fork();
  const original = await content(db, live.revisionId);
  const stale = await preview(live.groupId, draft.revisionId);
  const request = batch({ groupId: live.groupId, revisionId: draft.revisionId, generation: draft.generation },
    [question("extra")], { activeRevisionId: live.revisionId });
  const result = await call(db, "apply", request);
  const args = [admin, live.groupId, draft.revisionId, live.revisionId];
  await service();
  await denied(db, discard, [...args, stale.version], "40001");
  await owner();
  expect(await certify(db, { ...draft, generation: result.generation })).toBe("complete");
  const p = await preview(live.groupId, draft.revisionId);
  expect(p.changes).toMatchObject({ added: 1, modified: 0, removed: 0 });
  await service();
  await db.query(discard, [...args, p.version]);
  await owner();
  expect(await content(db, live.revisionId)).toEqual(original);
  expect((await db.query("select * from private.discarded_operations where revision_id=$1", [draft.revisionId])).rowCount).toBe(2);
  expect((await db.query("select public.qs_batch_receipt($1) receipt", [request])).rows[0].receipt)
    .toMatchObject({ revisionId: draft.revisionId, replayed: true, inserted: 1 });
  await denied(db, "select public.qs_batch_receipt($1)", [{ ...request, questions: [] }], "40001");
  await denied(db, "select private.qs_import_begin($1)", [input], "40001");
  const fresh = await call(db, "begin", { ...input, operationId: randomUUID() });
  const replacement = await finishCopy(db, { ...fresh, groupId: live.groupId });
  expect(replacement.revisionId).not.toBe(draft.revisionId);
  await denied(db, "select private.qs_import_apply($1)", [{ ...request, revisionId: replacement.revisionId, generation: replacement.generation }], "40001");
  expect(await content(db, replacement.revisionId)).toEqual(original);
});

it("rolls back a late failure after companion cleanup", async () => {
  const { live, draft } = await fork();
  const p = await preview(live.groupId, draft.revisionId);
  const before = await content(db, draft.revisionId);
  await db.query(`create function pg_temp.stop_discard() returns trigger language plpgsql as $$
    begin raise exception 'test failure'; end $$;
    create trigger test_failure before delete on public.edition_revisions for each row execute function pg_temp.stop_discard()`);
  await service();
  await denied(db, discard, [admin, live.groupId, draft.revisionId, live.revisionId, p.version], "P0001");
  await owner();
  expect(await preview(live.groupId, draft.revisionId)).toEqual(p);
  expect(await content(db, draft.revisionId)).toEqual(before);
  expect((await db.query("select * from private.discarded_drafts where revision_id=$1", [draft.revisionId])).rowCount).toBe(0);
});

it("blocks incomplete copies, dependent copies and running certification", async () => {
  const live = await published(db);
  const started = await call(db, "begin", {
    groupId: live.groupId, operationId: randomUUID(), activeRevisionId: live.revisionId, sourceId: live.revisionId,
  });
  const sql = "select public.preview_draft_discard($1,$2)";
  const args = [live.groupId, started.revisionId];
  await denied(db, sql, args, "40001");
  const completed = await finishCopy(db, { ...started, groupId: live.groupId });
  await db.query("savepoint dependency");
  const destination = (await db.query("insert into quiz_editions(quiz_id,number) select quiz_id,2 from quiz_editions where id=$1 returning id", [live.groupId])).rows[0].id;
  await call(db, "begin", { groupId: destination, sourceId: started.revisionId, activeRevisionId: null, operationId: randomUUID() });
  await denied(db, sql, args, "40001");
  await db.query("rollback to dependency");
  await db.query("select private.qs_cert_begin($1)", [{ revisionId: started.revisionId, generation: completed.generation, activeRevisionId: live.revisionId }]);
  await denied(db, sql, args, "40001");
});

it("requires a fresh whole-document replacement after a discard", async () => {
  const f = await fixture(db);
  const p = await preview(f.edition, f.draft);
  const document = basicQuiz();
  const { slug, title } = (await db.query("select slug,title from quizzes where id=$1", [f.quiz])).rows[0];
  const intent = { document: { ...document, quiz: { slug, title } }, action: "draft-revision", origin: "paste", fingerprint: "a".repeat(64) };
  await service();
  await db.query(discard, [admin, f.edition, f.draft, f.revision, p.version]);
  const sql = "select public.qs_admin_initialize($1,'import',$2) result";
  await denied(db, sql, [admin, intent], "40001");
  const next = (await db.query(sql, [admin, { ...intent, discardCount: 1 }])).rows[0].result;
  expect(next.revisionId).not.toBe(f.draft);
  await owner();
  expect((await preview(f.edition, next.revisionId)).count).toBe(2);
});

it("waits for a competing edit and rejects the pre-edit confirmation", async () => {
  const writer = await connect();
  try {
    const f = await fixture(writer);
    const p = await preview(f.edition, f.draft);
    const pid = (await db.query("select pg_backend_pid() pid")).rows[0].pid;
    await writer.query("begin");
    await writer.query("update edition_revisions set title='Modifica concorrente' where id=$1", [f.draft]);
    await service();
    const pending = db.query(discard, [admin, f.edition, f.draft, f.revision, p.version]).catch(error => error);
    let waited = false;
    for (let n = 0; n < 100; n++) {
      if ((await writer.query("select pg_backend_pid()=any(pg_blocking_pids($1)) waiting", [pid])).rows[0].waiting) {
        waited = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    await writer.query("commit");
    expect(waited).toBe(true);
    expect(await pending).toMatchObject({ code: "40001" });
    expect((await writer.query("select title from edition_revisions where id=$1", [f.draft])).rows[0].title).toBe("Modifica concorrente");
  } finally { await writer.end(); }
});

it("rejects a confirmation overtaken by publication and keeps the new active revision", async () => {
  const { live, draft } = await fork();
  expect(await certify(db, draft)).toBe("complete");
  const p = await preview(live.groupId, draft.revisionId);
  await certCall(db, "publish", publishInput(draft));
  await service();
  await denied(db, discard, [admin, live.groupId, draft.revisionId, live.revisionId, p.version], "40001");
  await owner();
  const current = await db.query("select active_revision_id from quiz_editions where id=$1", [live.groupId]);
  expect(current.rows[0].active_revision_id).toBe(draft.revisionId);
});
