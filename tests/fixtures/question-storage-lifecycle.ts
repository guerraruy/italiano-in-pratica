import type { Client } from "pg";
import { randomUUID } from "node:crypto";
export * from "./question-storage-publication";
import { certCall, certify, fixture, generation, call, type Target } from "./question-storage-publication";
export const migrationName = "20261116020000_companion_lifecycle.sql";
export async function published(db: Client) {
 const f = await fixture(db); if (await certify(db, f) !== "complete") throw Error("Synthetic certification failed");
 await certCall(db, "publish", { revisionId: f.revisionId, generation: f.generation, activeRevisionId: null, ruleVersion: "question-storage-v1" });
 return { ...f, activeRevisionId: f.revisionId };
}
export async function impact(db: Client, id: string) { return (await db.query("select public.preview_quiz_group_deletion($1) result", [id])).rows[0].result; }
export async function remove(db: Client, id: string, fingerprint?: string) {
 return (await db.query("select private.qs_delete_group($1,$2,'ELIMINA') result", [id, fingerprint ?? (await impact(db, id)).fingerprint])).rows[0].result;
}
export async function management(db: Client, id: string, operation = "unpublish") {
 const e = (await db.query("select to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') version,active_revision_id from public.quiz_editions where id=$1", [id])).rows[0];
 return { groupId: id, operation, version: e.version, activeRevisionId: e.active_revision_id };
}
export async function allocate(db: Client, input: object) { return (await db.query("select private.qs_allocate_group($1) result", [input])).rows[0].result; }
export async function copy(db: Client, f: Target) {
 const input = { ...await management(db, f.groupId), operation: undefined, number: 2, title: "Copia indipendente", operationId: randomUUID() };
 const result = await allocate(db, input); return { input, result };
}
export async function finishCopy(db: Client, result: { revisionId: string; groupId: string; step: number }) {
 let step = result.step;
 for (let n=0;n<40;n++) { const p = await call(db, "copy", { revisionId: result.revisionId, step, limit: 1 }); step=p.step; if(p.state==='complete') return { ...result, groupId: result.groupId as Target['groupId'], generation: Number(await generation(db,result.revisionId)), activeRevisionId: null as string | null }; }
 throw Error("Synthetic copy did not finish");
}
export async function manage(db: Client, input: object) { return (await db.query("select private.qs_manage_group($1) result", [input])).rows[0].result; }
