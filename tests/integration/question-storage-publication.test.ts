import type { Client } from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { certCall, certify, fixture, content, publishInput, attestation, connect, generation, identity, batch, call, type Target } from "../fixtures/question-storage-publication";
import { conjugationQuiz, pronounQuiz } from "../fixtures/import-schema";
let db: Client;
beforeAll(async () => { db = await connect(); await identity(db); });
afterAll(async () => { await db?.end(); });

it("requires complete certification independently of import completion and publishes without copying content", async () => {
 const f = await fixture(db);
 expect((await db.query("select state from private.revision_storage where revision_id=$1", [f.revisionId])).rows[0].state).toBe("copying");
 await expect(certCall(db, "publish", publishInput(f))).rejects.toMatchObject({ code: "40001" });
 const before = await content(db, f.revisionId);
 expect(await certify(db, f)).toBe("complete");
 const summary = (await db.query("select * from private.revision_summaries where revision_id=$1", [f.revisionId])).rows[0];
 expect(summary).toMatchObject({ complete: true, question_count: "2", selected_all_count: "2", engine: "independent", generation: String(f.generation), rule_version: "question-storage-v1" });
 await certCall(db, "publish", publishInput(f));
 expect(await content(db, f.revisionId)).toEqual(before);
 expect((await db.query("select status from public.edition_revisions where id=$1", [f.revisionId])).rows[0].status).toBe("published");
 await expect(certCall(db, "publish", publishInput(f))).rejects.toMatchObject({ code: "40001" });
 await db.query("begin");
 try {
  await db.query("set local role anon");
  const catalog = (await db.query("select public.qs_catalog_page() result")).rows[0].result;
  expect(catalog.groups.find((g: { id: string }) => g.id === f.groupId)).toBeTruthy();
  const prepared = (await db.query("select public.qs_prepare($1) result", [f.groupId])).rows[0].result;
  expect(JSON.stringify(prepared)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_digest/);
 } finally { await db.query("rollback"); }
});

it("checks earlier batches, advertised absent pairs, impersonal uniqueness and all pronoun slots", async () => {
 const missing = conjugationQuiz(); const last = missing.questions.pop()!;
 const f = await fixture(db, missing, "conjugation");
 expect(await certify(db, f)).toBe("failed");
 const appended = await call(db, "apply", batch(f, [last])); f.generation = appended.generation;
 expect(await certify(db, f)).toBe("complete");
 const slots = (await db.query("select candidate_count,required_count from private.revision_slot_counts where revision_id=$1", [f.revisionId])).rows;
 expect(slots).toHaveLength(6); expect(slots.every(s => s.candidate_count === "1" && s.required_count === 6)).toBe(true);
 const absent = conjugationQuiz(); absent.filters[0].values.push("essere");
 const a = await fixture(db, absent, "conjugation"); expect(await certify(db, a)).toBe("failed");
 const impersonal = conjugationQuiz(); impersonal.filters = [];
 impersonal.questions = [0, 1].map(i => ({ id: `single-${i}`, type: "text-input", prompt: "Forma sintetica", metadata: { verb: "andare", tense: "gerundio" }, acceptedAnswers: ["andando"] }));
 const i = await fixture(db, impersonal, "conjugation"); expect(await certify(db, i)).toBe("failed");
 const pronouns = pronounQuiz(); const p = await fixture(db, pronouns, "pronouns"); expect(await certify(db, p, 10)).toBe("complete");
 expect((await db.query("select selected_all_count from private.revision_summaries where revision_id=$1", [p.revisionId])).rows[0].selected_all_count).toBe("32");
});

it("resumes an interrupted page, binds exact replay and invalidates certified drafts on edits", async () => {
 const f = await fixture(db); await certCall(db, "begin", { revisionId: f.revisionId, generation: f.generation, activeRevisionId: null });
 const proof = await attestation(db, f);
 await db.query("begin"); await certCall(db, "attest", proof); await db.query("rollback");
 expect((await certCall(db, "page", { revisionId: f.revisionId, generation: f.generation })).step).toBe(0);
 await certCall(db, "attest", proof);
 expect(await certCall(db, "attest", proof)).toMatchObject({ replayed: true });
 await expect(certCall(db, "attest", { ...proof, pageHash: "00".repeat(32) })).rejects.toMatchObject({ code: "40001" });
 expect(await certify(db, f)).toBe("complete");
 await expect(db.query("delete from private.revision_inventory where revision_id=$1", [f.revisionId])).rejects.toMatchObject({ code: "23514" });
 const old = { ...f };
 await db.query("update public.edition_revisions set title='Bozza modificata' where id=$1", [f.revisionId]);
 f.generation = Number(await generation(db, f.revisionId));
 expect((await db.query("select state,verified_digest from private.revision_storage where revision_id=$1", [f.revisionId])).rows[0]).toEqual({ state: "copying", verified_digest: null });
 await expect(certCall(db, "publish", publishInput(old))).rejects.toMatchObject({ code: "40001" });
 expect(await certify(db, f)).toBe("complete");
});

it("rolls back publication before and after the pointer statement and retains a recoverable draft", async () => {
 const f = await fixture(db); expect(await certify(db, f)).toBe("complete");
 for (const timing of ["before", "after"]) {
  await db.query("begin");
  try {
   await db.query("create function public.qs07_fault() returns trigger language plpgsql as $$ begin raise exception 'Errore sintetico'; end $$");
   await db.query(`create trigger qs07_fault ${timing} update on public.quiz_editions for each row execute function public.qs07_fault()`);
   await db.query("savepoint publication");
   await expect(certCall(db, "publish", publishInput(f))).rejects.toMatchObject({ code: "P0001" });
   await db.query("rollback to savepoint publication");
   expect((await db.query("select status from public.edition_revisions where id=$1", [f.revisionId])).rows[0].status).toBe("draft");
   expect((await db.query("select * from private.publication_receipts where revision_id=$1", [f.revisionId])).rows).toHaveLength(0);
  } finally { await db.query("rollback"); }
 }
 await certCall(db, "publish", publishInput(f));
 const original = await content(db, f.revisionId);
 const current = await recover(db, f, f.revisionId);
 expect(await certify(db, current)).toBe("complete"); await certCall(db, "publish", publishInput(current));
 const historical = await recover(db, current, f.revisionId);
 expect(await content(db, historical.revisionId)).toEqual(original);
 expect(await certify(db, historical)).toBe("complete");
 expect(await content(db, f.revisionId)).toEqual(original);
 const grading = (await db.query("select * from public.get_attempt_grading_items($1,$2,$3)", [f.groupId, f.revisionId, original.map(q => q.question_id)])).rows;
 expect(JSON.stringify(grading)).toContain("sono andata");
});

async function recover(db: Client, current: Target, sourceId: string) {
 const { randomUUID } = await import("node:crypto");
 const result = await call(db, "begin", { groupId: current.groupId, sourceId, activeRevisionId: current.revisionId, operationId: randomUUID(), recovery: true });
 let step = result.step;
 for (let count = 0; count < 100; count++) {
  const progress = await call(db, "copy", { revisionId: result.revisionId, step, limit: 2 }); step = progress.step;
  if (progress.state === "complete") break;
 }
 return { ...current, revisionId: result.revisionId as string, generation: Number(await generation(db, result.revisionId)), activeRevisionId: current.revisionId };
}

it("serializes competing publishers and exposes only committed old-or-new publications", async () => {
 const f = await fixture(db); expect(await certify(db, f)).toBe("complete");
 const { openAdminAuthFixture } = await import("../fixtures/admin-auth");
 const auth = await openAdminAuthFixture(); const secondAdmin = await auth.identity();
 const other = await connect(); const reader = await connect(); await identity(other, secondAdmin.id);
 try {
  await db.query("begin"); await certCall(db, "publish", publishInput(f));
  const competing = certCall(other, "publish", publishInput(f)).catch(error => error);
  for (let n = 0; n < 50; n++) {
   if ((await reader.query("select exists(select 1 from pg_stat_activity where cardinality(pg_blocking_pids(pid))>0 and query like '%private.qs_publish%') blocked")).rows[0].blocked) break;
   await new Promise(resolve => setTimeout(resolve, 10));
  }
  expect((await reader.query("select exists(select 1 from pg_stat_activity where cardinality(pg_blocking_pids(pid))>0 and query like '%private.qs_publish%') blocked")).rows[0].blocked).toBe(true);
  // Independent reader sees the pre-transaction pointer until commit.
  expect((await reader.query("select active_revision_id from public.quiz_editions where id=$1", [f.groupId])).rows[0].active_revision_id).toBeNull();
  await db.query("commit");
  expect(await competing).toMatchObject({ code: "40001" });
  expect((await reader.query("select active_revision_id from public.quiz_editions where id=$1", [f.groupId])).rows[0].active_revision_id).toBe(f.revisionId);
 } finally { await db.query("rollback"); await other.end(); await reader.end(); await auth.close(); }
});

it("certifies mixed paradigms and exact inventory/slot summaries, retaining all answer alternatives", async () => {
 const { imperativeMixedQuiz } = await import("../fixtures/imperative");
 const { validateQuizJson } = await import("@/lib/validation/import-schema");
 const data = imperativeMixedQuiz(["andare"]);
 expect(validateQuizJson(JSON.stringify(data), { mode: "publish" }).success).toBe(true);
 const f = await fixture(db, data, "conjugation"); expect(await certify(db, f, 5)).toBe("complete");
 const inventory = (await db.query("select dimension,value,question_count from private.revision_inventory where revision_id=$1 order by dimension,value collate \"C\"", [f.revisionId])).rows;
 const expected = new Map<string, number>();
 for (const question of data.questions) {
  for (const [dimension, value] of Object.entries(question.metadata ?? {})) expected.set(`${dimension}:${value}`, (expected.get(`${dimension}:${value}`) ?? 0) + 1);
  if (!question.metadata?.subtopic) expected.set("subtopic:__unassigned", (expected.get("subtopic:__unassigned") ?? 0) + 1);
 }
 expect(new Map(inventory.map(i => [`${i.dimension}:${i.value}`, Number(i.question_count)]))).toEqual(expected);
 const slots = (await db.query("select block_kind,block_key,slot_key,candidate_count from private.revision_slot_counts where revision_id=$1", [f.revisionId])).rows;
 expect(slots).toHaveLength(16);
 expect(slots.filter(s => s.block_kind === "imperative-four-person")).toHaveLength(8);
 expect(slots.every(s => s.candidate_count === "1")).toBe(true);
 expect((await db.query("select selected_all_count from private.revision_summaries where revision_id=$1", [f.revisionId])).rows[0].selected_all_count).toBe("16");
 const missing = structuredClone(data); missing.questions = missing.questions.filter(q => !(q.metadata?.tense === "imperativo" && q.metadata?.polarity === "negative"));
 expect(validateQuizJson(JSON.stringify(missing), { mode: "publish" }).success).toBe(false);
 const partial = await fixture(db, missing, "conjugation"); expect(await certify(db, partial, 5)).toBe("failed");
 const unchanged = await content(db, f.revisionId);
 await certCall(db, "publish", publishInput(f)); expect(await content(db, f.revisionId)).toEqual(unchanged);
});

it("invalidates an in-progress run after concurrent import and rejects incomplete/inconsistent fork jobs", async () => {
 const f = await fixture(db);
 await certCall(db, "begin", { revisionId: f.revisionId, generation: f.generation, activeRevisionId: null });
 const proof = await attestation(db, f);
 const writer = await connect(); await identity(writer);
 try {
  const appended = await call(writer, "apply", batch(f, [{ id: "later", type: "text-input", prompt: "Nuova domanda", metadata: { category: "articoli" }, acceptedAnswers: ["lo"] }]));
  await expect(certCall(db, "attest", proof)).rejects.toMatchObject({ code: "40001" });
  f.generation = appended.generation; expect(await certify(db, f)).toBe("complete");
 } finally { await writer.end(); }
 const broken = await fixture(db);
 // S-QS-08A now rejects inconsistent copy identity before certification can
 // observe it. Preserve that stronger guard instead of bypassing the trigger.
 await expect(db.query("update private.draft_copy_jobs set request_hash=decode(repeat('ff',32),'hex') where revision_id=$1", [broken.revisionId])).rejects.toMatchObject({ code: "23514" });
 expect(await certify(db, broken)).toBe("complete");
 await certCall(db, "publish", publishInput(broken));
 // A genuine uncompleted fork exercises the certification precondition without
 // artificially rewinding a completed immutable job.
 const partial = await call(db, "begin", { groupId: broken.groupId, sourceId: broken.revisionId, activeRevisionId: broken.revisionId, operationId: crypto.randomUUID() });
 await expect(certCall(db, "begin", { revisionId: partial.revisionId, generation: partial.generation, activeRevisionId: broken.revisionId })).rejects.toMatchObject({ code: "40001" });
});

it("rejects disabled shuffling, empty collections and structurally invalid membership references with protected audit status", async () => {
 const { basicQuiz } = await import("../fixtures/import-schema");
 const data = basicQuiz(); data.edition.settings.shuffleQuestions = false;
 const f = await fixture(db, data); expect(await certify(db, f)).toBe("failed");
 const status = (await db.query("select public.qs_validation_status($1) data", [{ revisionId: f.revisionId, generation: f.generation }])).rows[0].data;
 expect(status).toMatchObject({ status: "failed", checkedCount: 2 }); expect(status.errorCount).toBeGreaterThan(0);
 expect(JSON.stringify(status)).not.toMatch(/sono andata|correctOptionId|acceptedAnswers|content_hash|version_id/);
 const empty = await fixture(db);
 await db.query("delete from private.revision_question_memberships where revision_id=$1", [empty.revisionId]); empty.generation = Number(await generation(db, empty.revisionId));
 expect(await certify(db, empty)).toBe("failed");
 const valid = await fixture(db); const original = await content(db, valid.revisionId);
 for (const sql of [
  "update private.revision_question_memberships set question_id='duplicate' where revision_id=$1",
  "update private.revision_question_memberships set version_id='00000000-0000-4000-8000-000000000001' where revision_id=$1",
  "update private.revision_question_memberships set person='io' where revision_id=$1",
 ]) await expect(db.query(sql, [valid.revisionId])).rejects.toMatchObject({ code: expect.stringMatching(/^(23514|23505|23503)$/) });
 expect(await content(db, valid.revisionId)).toEqual(original);
});

it("retains all-questions/reflexive/ne policies and invalidates material family changes without changing content", async () => {
 const { basicQuiz } = await import("../fixtures/import-schema");
 const data = basicQuiz(); data.edition.settings.questionSelection = "all-questions"; data.filters = [];
 data.questions = ["ne", "reflexive-ne", "reflexive-unstressed"].map((category, i) => ({ id: `independent-${i}`, type: "text-input", prompt: "Domanda sintetica", metadata: { category }, acceptedAnswers: ["ne", "l’", "l'"] }));
 const f = await fixture(db, data, "pronouns"); expect(await certify(db, f, 1)).toBe("complete");
 const summary = (await db.query("select content_digest,selected_all_count from private.revision_summaries where revision_id=$1", [f.revisionId])).rows[0];
 expect(summary.selected_all_count).toBe("3");
 expect((await db.query("select * from private.revision_slot_counts where revision_id=$1", [f.revisionId])).rows).toHaveLength(0);
 const before = await content(db, f.revisionId);
 const family = (await db.query("select q.id,q.title from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id where e.id=$1", [f.groupId])).rows[0];
 await db.query("update public.quizzes set title='Titolo modificato' where id=$1", [family.id]);
 await db.query("update public.quizzes set title=$2 where id=$1", [family.id, family.title]);
 f.generation = Number(await generation(db, f.revisionId)); expect(await certify(db, f, 5)).toBe("complete");
 expect((await db.query("select content_digest from private.revision_summaries where revision_id=$1", [f.revisionId])).rows[0].content_digest).toEqual(summary.content_digest);
 expect(await content(db, f.revisionId)).toEqual(before);
});
