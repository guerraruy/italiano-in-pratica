import type { Client } from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { admin, batch, call, connect, draft, identity, question } from "../fixtures/question-storage-imports";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db?.end(); });
it("keeps private operations/storage default denied for every application role", async () => {
  for (const role of ["anon", "authenticated", "service_role"]) {
    for (const name of ["qs_import_begin", "qs_import_copy", "qs_import_apply", "qs_admin_page"]) {
      expect((await db.query("select has_function_privilege($1,$2,'execute') allowed", [role, `private.${name}(jsonb)`])).rows[0].allowed).toBe(false);
    }
    expect((await db.query("select has_table_privilege($1,'private.draft_copy_jobs','select,insert,update,delete') allowed", [role])).rows[0].allowed).toBe(false);
  }
});
it("requires live verified approved admin before private writes or protected previews and keeps public writes closed", async () => {
  const f = await draft(db);
  for (const actor of [null, "10000000-0000-4000-8000-000000000002", "10000000-0000-4000-8000-000000000004", "10000000-0000-4000-8000-000000000005", "10000000-0000-4000-8000-000000000006", "10000000-0000-4000-8000-000000000007"]) {
    await identity(db, actor);
    await expect(call(db, "apply", batch(f))).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("select public.qs_preview_page($1)", [{ revisionId: f.revisionId, generation: 0 }])).rejects.toMatchObject({ code: "42501" });
  }
  await identity(db);
  for (const name of ["qs_begin_draft", "qs_copy_draft_page", "qs_apply_batch", "qs_edit_items"]) {
    await expect(db.query(`select public.${name}('{}')`)).rejects.toMatchObject({ code: "55000" });
  }
  await expect(db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revisionId])).rejects.toMatchObject({ code: "23514" });
  // The foundation and separately installed parity guard use different denial
  // codes; both must keep this versions revision uncertified.
  await expect(db.query("update private.revision_storage set state='ready',verified_digest=decode(repeat('00',32),'hex'),verified_at=now(),verified_count=0 where revision_id=$1", [f.revisionId])).rejects.toMatchObject({ code: expect.stringMatching(/^(23514|42501)$/) });
  expect((await db.query("select state,verified_digest from private.revision_storage where revision_id=$1", [f.revisionId])).rows[0]).toEqual({ state: "copying", verified_digest: null });
});
it("does not expose draft keys, jobs or internal version identity through public practice projections", async () => {
  const f = await draft(db); await call(db, "apply", batch(f));
  await db.query("begin");
  try {
    await db.query("set local role anon");
    const catalog = (await db.query("select public.qs_catalog_page() result")).rows[0].result;
    expect(JSON.stringify(catalog)).not.toMatch(/acceptedAnswers|correctOptionId|content_hash|version_id|draft_copy_jobs/);
    expect(catalog.groups.some((g: { id: string }) => g.id === f.groupId)).toBe(false);
    await expect(db.query("select public.qs_prepare($1)", [f.groupId])).rejects.toMatchObject({ code: "P0002" });
  } finally { await db.query("rollback"); }
});

it("checks actual JWT/SQL roles for all learner/admin states, live revocation and receipt actor isolation", async () => {
  const auth = await openAdminAuthFixture();
  try {
    const f = await draft(db), input = batch(f);
    await call(db, "apply", input);
    for (const role of ["student", "admin"]) for (const status of ["pending", "approved", "rejected", "suspended", "unverified"]) {
      const actor = await auth.identity(role, status === "unverified" ? "approved" : status);
      const client = auth.client();
      expect((await client.auth.signInWithPassword(actor)).error).toBeNull();
      if (status === "unverified") await auth.db.query("update auth.users set email_confirmed_at=null where id=$1", [actor.id]);
      const read = await client.rpc("qs_preview_page", { input: { revisionId: f.revisionId, generation: 0 } });
      const approved = role === "admin" && status === "approved";
      // Authorized admin reaches concurrency checking; everybody else is denied first.
      expect(read.error?.code).toBe(approved ? "40001" : "42501");
      const closed = await client.rpc("qs_apply_batch", { input });
      expect(closed.error?.code).toBe(approved ? "55000" : "42501");
      expect((await client.from("revision_answer_keys").select("*").eq("revision_id", f.revisionId)).data ?? []).toEqual([]);
      if (approved) {
        await identity(db, actor.id);
        await expect(call(db, "apply", input)).rejects.toMatchObject({ code: "40001" });
        await auth.db.query("update public.profiles set approval_status='suspended' where id=$1", [actor.id]);
        expect((await client.rpc("qs_import_status", { input: { groupId: f.groupId, operationId: input.operationId } })).error?.code).toBe("42501");
        await identity(db);
      }
    }
  } finally { await auth.close(); await identity(db); }
}, 60000);

it("allows actor erasure without deleting content or making cleared receipts claimable", async () => {
  const auth = await openAdminAuthFixture();
  let revisionId = "", input: ReturnType<typeof batch> | undefined;
  try {
    // Keep the existing protected revision creator. Only the separate batch
    // actor has erasure-compatible receipt attribution in this scenario.
    const target = await draft(db);
    const actor = await auth.identity();
    await identity(db, actor.id);
    revisionId = target.revisionId;
    input = batch(target);
    await call(db, "apply", input);
  } finally { await auth.close(); await identity(db); }
  expect((await db.query("select actor_id from private.draft_copy_jobs where revision_id=$1", [revisionId])).rows).toEqual([{ actor_id: admin }]);
  expect((await db.query("select actor_id from private.import_batches where revision_id=$1", [revisionId])).rows).toEqual([{ actor_id: null }]);
  expect((await db.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1", [revisionId])).rows[0].n).toBe(1);
  await expect(call(db, "apply", input!)).rejects.toMatchObject({ code: "40001" });
}, 30000);

it("blocks old full-import clients from creating a parallel legacy draft in a versions group", async () => {
  const f = await draft(db);
  const quiz = (await db.query("select q.slug,q.title from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id where e.id=$1", [f.groupId])).rows[0];
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    expect((await db.query("select public.qs_legacy_group_writable($1) allowed", [f.groupId])).rows[0].allowed).toBe(false);
    await expect(db.query("select public.import_quiz_draft($1,'draft-revision','paste',$2)", [{ schemaVersion: 1, quiz, edition: { number: 1, title: "Bozza parallela", settings: { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" } }, filters: [], questions: [question("legacy-bypass")] }, "ef".repeat(32)])).rejects.toMatchObject({ code: "42501" });
  } finally { await db.query("rollback"); }
  expect((await db.query("select count(*)::int n from public.edition_revisions where edition_id=$1", [f.groupId])).rows[0].n).toBe(1);
});
