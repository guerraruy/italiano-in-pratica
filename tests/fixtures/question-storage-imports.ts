import { randomUUID, createHash } from "node:crypto";
import type { Client } from "pg";
import { connect, question, generation } from "./question-storage";
export { connect, question, generation };
export const admin = "10000000-0000-4000-8000-000000000001";
export async function identity(db: Client, actor: string | null = admin) {
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role: actor ? "authenticated" : "anon", sub: actor })]);
}
export async function call(db: Client, operation: "begin" | "copy" | "apply", input: object) {
  return (await db.query(`select private.qs_import_${operation}($1::jsonb) result`, [JSON.stringify(input)])).rows[0].result;
}
export async function emptyGroup(db: Client, category = "grammar:articoli") {
  const quiz = randomUUID(), groupId = randomUUID();
  await db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Gruppo sintetico',$3)", [quiz, `imports-${quiz}`, category]);
  await db.query("insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)", [groupId, quiz]);
  return groupId;
}
export async function draft(db: Client, category = "grammar:articoli") {
  await identity(db);
  const groupId = await emptyGroup(db, category);
  const result = await call(db, "begin", { groupId, sourceId: null, activeRevisionId: null, operationId: randomUUID(), title: "Bozza sintetica", settings: { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" } });
  return { groupId, revisionId: result.revisionId as string, generation: result.generation as number };
}
export function batch(f: { groupId: string; revisionId: string; generation: number }, questions = [question()], extra = {}) {
  return { ...f, operationId: randomUUID(), activeRevisionId: null, action: "append", rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"), origin: "paste", questions, filters: [], ...extra };
}
export async function rows(db: Client, revision: string) {
  return (await db.query("select question_id,position::int,version_id from private.revision_question_memberships where revision_id=$1 order by position", [revision])).rows;
}
