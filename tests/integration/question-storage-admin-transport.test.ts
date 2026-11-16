import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz } from "../fixtures/import-schema";
import { validateCertificationPage } from "@/lib/validation/revision-certification";
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
let f: Awaited<ReturnType<typeof openTransportFixture>>;
beforeAll(async () => { f = await openTransportFixture(); await f.gate(true); });
afterAll(async () => { await f?.close(); });
function batch(target: { groupId: string; revisionId: string; generation: number }, id = randomUUID()) {
 const questions = basicQuiz().questions.map(q => ({ ...q, id: `${q.id}-${id}` }));
 return { groupId: target.groupId, revisionId: target.revisionId, generation: target.generation, activeRevisionId: null, operationId: randomUUID(), action: "append", origin: "paste", rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"), questions, filters: [] };
}
async function certify(target: { revisionId: string; generation: number; activeRevisionId: string | null }) {
 const input = { revisionId: target.revisionId, generation: target.generation, activeRevisionId: target.activeRevisionId };
 await f.invoke("cert-begin", input);
 for (let i = 0; i < 30; i++) {
  const page = await f.invoke("cert-page", { revisionId: target.revisionId, generation: target.generation, limit: 1 });
  if (page.status !== "running") return page.status;
  const intent = { revisionId: target.revisionId, generation: target.generation, step: page.step, limit: 1, pageHash: page.pageHash, errors: validateCertificationPage(page) };
  await f.invoke("cert-attest", intent);
  if (i === 0) await f.invoke("cert-attest", intent); // exact lost-ACK replay
 }
 throw Error("Finite synthetic certification budget exhausted");
}
it("executes real service PostgREST begin/append with exact receipt replay after later generations", async () => {
 const draft = await f.draft(), input = batch(draft);
 const first = await f.invoke("append", input);
 await f.invoke("append", batch({ ...draft, generation: first.generation }));
 expect(await f.invoke("append", input)).toEqual({ ...first, replayed: true });
 await expect(f.invoke("append", { ...input, rawSha256: "b".repeat(64) })).rejects.toMatchObject({ code: "40001" });
 expect(Number((await f.db.query("select count(*) from private.revision_question_memberships where revision_id=$1", [draft.revisionId])).rows[0].count)).toBe(4);
});
it("serializes competing same-generation append operations without partial writes", async () => {
 const draft = await f.draft();
 const results = await Promise.all([f.rpc("append", batch(draft)), f.rpc("append", batch(draft))]);
 expect(results.filter(r => !r.error)).toHaveLength(1);
 expect(results.find(r => r.error)?.error?.code).toBe("40001");
 expect(Number((await f.db.query("select count(*) from private.import_batches where revision_id=$1", [draft.revisionId])).rows[0].count)).toBe(1);
});
it("certifies, publishes, forks and resumes with destination-owned independent copying", async () => {
 const draft = await f.draft(); const inserted = await f.invoke("append", batch(draft));
 const target = { revisionId: draft.revisionId, generation: inserted.generation, activeRevisionId: null };
 expect(await certify(target)).toBe("complete");
 const status = await f.invoke("cert-status", { revisionId: target.revisionId, generation: target.generation });
 expect(status).toMatchObject({ status: "complete", checkedCount: 2 });
 expect(JSON.stringify(status)).not.toMatch(/acceptedAnswers|correctOptionId|pageHash|content_hash/);
 await f.invoke("publish", { ...target, ruleVersion: "question-storage-v1" });
 await expect(f.invoke("publish", { ...target, ruleVersion: "question-storage-v1" })).rejects.toMatchObject({ code: "40001" });
 const learner=await f.identity('student','approved'), attempt=randomUUID();
 const members=(await f.db.query("select private.qs_question_document(version_id) document from private.revision_question_memberships where revision_id=$1 order by position",[target.revisionId])).rows;
 const saved=await f.service.rpc('save_graded_attempt',{learner_id:learner.id,attempt_id:attempt,pinned_edition:draft.groupId,pinned_revision:target.revisionId,selected_filters:{},started_seconds:Math.floor(Date.now()/1000)-1,total_items:2,correct_items:0,graded_items:members.map(({document:q})=>({questionId:q.id,answer:'',correct:false,optionOrder:q.options?.map((o:{id:string})=>o.id)??null}))});
 expect(saved.error?.code).toBe('23503');
 expect(Number((await f.db.query('select count(*) from public.attempts where id=$1',[attempt])).rows[0].count)).toBe(0);

 const row = (await f.db.query("select updated_at::text version,active_revision_id from public.quiz_editions where id=$1", [draft.groupId])).rows[0];
 const intent = { groupId: draft.groupId, version: row.version, activeRevisionId: row.active_revision_id, operationId: randomUUID(), number: 2, title: "Copia indipendente" };
 const allocated = await f.invoke("allocate", intent);
 expect(await f.invoke("allocate", intent)).toMatchObject({ groupId: allocated.groupId, replayed: true });
 expect(await f.invoke("allocation-status", { groupId: draft.groupId, operationId: intent.operationId })).toMatchObject({ revisionId: allocated.revisionId });
 let step = allocated.step;
 for (let i=0;i<30;i++) { const p = await f.invoke("copy", { revisionId: allocated.revisionId, step, limit: 1 }); step=p.step; if(p.state==='complete') break; }
 expect(await f.invoke("copy", { revisionId: allocated.revisionId, step: 0 })).toMatchObject({ state: "complete", replayed: true });
 expect(Number((await f.db.query("select count(*) from private.question_versions where edition_id=$1", [allocated.groupId])).rows[0].count)).toBe(2);
 const hidden = await f.invoke("unpublish", { groupId: draft.groupId, version: row.version, activeRevisionId: target.revisionId }); expect(hidden).toBe(draft.groupId);
 const current = (await f.db.query("select updated_at::text version from public.quiz_editions where id=$1", [draft.groupId])).rows[0];
 await f.invoke("archive", { groupId: draft.groupId, version: current.version, activeRevisionId: target.revisionId });
 await f.db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: f.actor.id, role: "authenticated" })]);
 const impact = (await f.db.query("select public.preview_quiz_group_deletion($1) result", [draft.groupId])).rows[0].result;
 await expect(f.invoke("delete", { groupId: draft.groupId, fingerprint: impact.fingerprint, confirmation: "elimina" })).rejects.toMatchObject({ code: "22023" });
 await f.invoke("delete", { groupId: draft.groupId, fingerprint: impact.fingerprint, confirmation: "ELIMINA" });
 expect(Number((await f.db.query("select count(*) from private.question_versions where edition_id=$1", [allocated.groupId])).rows[0].count)).toBe(2);
 expect((await f.invoke("allocation-status", { groupId: draft.groupId, operationId: intent.operationId })).groupId).toBe(allocated.groupId);
});
it("rejects missing certification, cross-group fork and mismatched membership target", async () => {
 const one = await f.draft(), two = await f.draft();
 await expect(f.invoke("publish", { revisionId: one.revisionId, generation: one.generation, activeRevisionId: null, ruleVersion: "question-storage-v1" })).rejects.toMatchObject({ code: "40001" });
 const empty = await f.empty();
 await expect(f.invoke("begin", { groupId: empty.groupId, sourceId: one.revisionId, activeRevisionId: null, operationId: randomUUID() })).rejects.toMatchObject({ code: "40001" });
 await expect(f.invoke("append", { ...batch(one), groupId: two.groupId })).rejects.toMatchObject({ code: "40001" });
});
it("invalidates a running certificate after an edit and retains exact immutable content", async () => {
 const draft = await f.draft(); const inserted=await f.invoke("append", batch(draft));
 await f.invoke("cert-begin", { revisionId:draft.revisionId,generation:inserted.generation,activeRevisionId:null });
 const member=(await f.db.query("select question_id,version_id from private.revision_question_memberships where revision_id=$1 order by position limit 1",[draft.revisionId])).rows[0];
 await f.invoke("edit", { groupId:draft.groupId,revisionId:draft.revisionId,generation:inserted.generation,activeRevisionId:null,operationId:randomUUID(),action:"edit",origin:"editor",rawSha256:"a".repeat(64),questions:[{id:member.question_id,expectedVersion:member.version_id,remove:true}] });
 await expect(f.invoke("cert-page", {revisionId:draft.revisionId,generation:inserted.generation,limit:1})).rejects.toMatchObject({code:"40001"});
 expect(Number((await f.db.query("select count(*) from private.question_versions where edition_id=$1",[draft.groupId])).rows[0].count)).toBe(2);
});
