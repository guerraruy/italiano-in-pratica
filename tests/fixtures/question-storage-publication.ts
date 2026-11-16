import type { Client } from "pg";
import { createHash } from "node:crypto";
import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";
import * as imports from "./question-storage-imports";
import * as storage from "./question-storage";
const importBatch = imports.batch;
export const connect = () => storage.connect();
export const generation = (db: Client, revision: string) => storage.generation(db, revision);
export const identity = (db: Client, actor?: string | null) => imports.identity(db, actor);
export const draft = (db: Client, category?: string) => imports.draft(db, category);
export const call = (db: Client, operation: "begin" | "copy" | "apply", input: object) => imports.call(db, operation, input);
import { basicQuiz } from "./import-schema";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
export function batch(target: Parameters<typeof importBatch>[0], questions: unknown[], extra = {}) {
  return { ...importBatch(target, undefined, extra), rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"), questions };
}
export async function certCall(db: Client, name: "begin" | "page" | "attest" | "publish", input: object) {
  const functionName = name === "publish" ? "qs_publish" : `qs_cert_${name}`;
  return (await db.query(`select private.${functionName}($1::jsonb) result`, [JSON.stringify(input)])).rows[0].result;
}
export async function fixture(db: Client, data: QuizImportV1 = basicQuiz(), category = "grammar:articoli") {
  const f = await draft(db, category);
  await db.query("update public.edition_revisions set settings=$2 where id=$1", [f.revisionId, data.edition.settings]);
  f.generation = Number(await generation(db, f.revisionId));
  const result = await call(db, "apply", batch(f, data.questions, { filters: data.filters }));
  return { ...f, generation: result.generation as number, activeRevisionId: null as string | null };
}
export type Target = Awaited<ReturnType<typeof fixture>>;
export const publishInput = (f: Target) => ({ revisionId: f.revisionId, generation: f.generation, activeRevisionId: f.activeRevisionId, ruleVersion: "question-storage-v1" });
export async function attestation(db: Client, f: Target, limit = 2) {
  const page = await certCall(db, "page", { revisionId: f.revisionId, generation: f.generation, limit }) as CertificationPage;
  return { revisionId: f.revisionId, generation: f.generation, step: page.step, limit, pageHash: page.pageHash, errors: validateCertificationPage(page) };
}
export async function certify(db: Client, f: Target, limit = 2) {
  const input = { revisionId: f.revisionId, generation: f.generation, activeRevisionId: f.activeRevisionId };
  await certCall(db, "begin", input);
  for (let steps = 0; steps < 200; steps++) {
    const page = await certCall(db, "page", { revisionId: f.revisionId, generation: f.generation, limit }) as CertificationPage;
    if (page.status !== "running") return page.status;
    await certCall(db, "attest", { revisionId: f.revisionId, generation: f.generation, step: page.step, limit, pageHash: page.pageHash, errors: validateCertificationPage(page) });
  }
  throw new Error("Certificazione sintetica non terminata.");
}
export async function content(db: Client, revisionId: string) {
  return (await db.query(`select m.question_id,m.version_id,m.position,private.qs_question_document(m.version_id) document
    from private.revision_question_memberships m where revision_id=$1 order by position`, [revisionId])).rows;
}
