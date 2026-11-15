import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { expect } from "vitest";
import { requireTestEnvironment } from "./test-environment";

export const migrationName = "20261115010000_question_storage_foundation.sql";
export const tables = ["question_versions", "question_version_keys", "revision_storage", "revision_question_memberships",
  "revision_filter_definitions", "revision_filter_values", "revision_summaries", "revision_inventory", "revision_slot_counts",
  "import_batches", "revision_validation", "revision_validation_errors"];
export function connection() {
  requireTestEnvironment();
  return new Client({ connectionString: process.env.TEST_DATABASE_URL, ssl: false, connectionTimeoutMillis: 5000 });
}
export async function connect() {
  const db = connection(); await db.connect();
  expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows).toEqual([{ slug: "ripasso-sintetico" }]);
  return db;
}
export async function foundationFixture(db: Client, backend = "versions", category = "grammar:articoli") {
  const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
  await db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Verifica archivio',$3)", [quiz, `storage-${quiz}`, category]);
  await db.query("insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)", [edition, quiz]);
  await db.query(`insert into public.edition_revisions(id,edition_id,number,title,settings) values($1,$2,1,'Verifica archivio',
    '{"shuffleQuestions":true,"shuffleOptions":true,"correctionMode":"after-submit"}')`, [revision, edition]);
  await db.query("insert into private.revision_storage(revision_id,edition_id,backend,state) values($1,$2,$3,'copying')", [revision, edition, backend]);
  return { quiz, edition, revision };
}
export const question = (id = "q1", extra: Record<string, unknown> = {}) => ({ id, type: "text-input", prompt: "Scrivi l’articolo.", metadata: { category: "articoli" }, acceptedAnswers: ["l’", "lo"], ...extra });
export async function put(db: Client, edition: string, document = question()) {
  return (await db.query("select private.qs_put_question($1,$2::jsonb) id", [edition, JSON.stringify(document)])).rows[0].id as string;
}
export async function member(db: Client, revision: string, version: string, position = 0) {
  await db.query(`insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,category,verb,tense,polarity,person,pronoun_variant,subtopic)
    select $1,edition_id,question_id,version_id,type,$3,metadata->>'category',metadata->>'verb',metadata->>'tense',metadata->>'polarity',metadata->>'person',metadata->>'pronounVariant',metadata->>'subtopic'
    from private.question_versions where version_id=$2`, [revision, version, position]);
}
export async function denied(db: Client, sql: string, params: unknown[] = [], code = "23514") {
  await db.query("savepoint qs_negative");
  try { await expect(db.query(sql, params)).rejects.toMatchObject({ code }); }
  finally { await db.query("rollback to savepoint qs_negative"); await db.query("release savepoint qs_negative"); }
}
export async function generation(db: Client, revision: string) {
  return (await db.query("select generation from private.revision_storage where revision_id=$1", [revision])).rows[0].generation as string;
}
