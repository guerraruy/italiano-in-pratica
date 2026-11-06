import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { impersonalQuiz, mixedConjugationQuiz } from "@/tests/fixtures/impersonal";
import { multiConjugationQuiz } from "@/tests/fixtures/conjugation-multi";
import { saveImport, getDraftPreview, getPublishedRevisionPreview } from "@/lib/admin/import";
import { previewIncremental, applyIncremental } from "@/lib/admin/incremental";
import { publishDraft } from "@/lib/admin/publication";
import { saveDraft } from "@/lib/admin/editor";
import { createCorrection } from "@/lib/admin/revisions";
import { exportConjugationCoverage } from "@/lib/admin/coverage";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession, verifyAttempt } from "@/lib/attempts/envelope";
import { persistAttempt } from "@/lib/attempts/persistence";
import { getHistoryDetail, getProgress } from "@/lib/history/queries";
import { metadataSchemaV1 } from "@/lib/validation/import-schema";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import { PRONOUN_SUBJECTS } from "@/lib/quiz/metadata";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: ReturnType<typeof fixture.client>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
async function setup(data: QuizImportV1, publish = true) {
  data = structuredClone(data); data.quiz.slug = `impersonal-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste"); if (!saved.success) throw Error(JSON.stringify(saved));
  const draft = await getDraftPreview(saved.id);
  if (publish) expect(await publishDraft(saved.id, { version: draft.version, activeRevisionId: null })).toEqual({ success: true });
  return { id: saved.id, group: draft.editionId, data };
}
async function publish(id: string) { const d = await getDraftPreview(id); return publishDraft(id, { version: d.version, activeRevisionId: d.activeRevisionId }); }
const session = newAnonymousSession();
beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client(); expect((await client.auth.signInWithPassword(admin)).error).toBeNull(); });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    const ids = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows.map(r => r.id);
    await fixture.db.query("delete from attempt_answers where attempt_id in(select id from attempts where edition_id=any($1::uuid[]))", [ids]);
    await fixture.db.query("delete from attempts where edition_id=any($1::uuid[])", [ids]);
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select id from edition_revisions where edition_id=any($1::uuid[]))`, [ids]);
    await fixture.db.query("delete from edition_revisions where edition_id=any($1::uuid[])", [ids]);
    await fixture.db.query("delete from quiz_editions where id=any($1::uuid[])", [ids]); await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
it.each(["gerundio", "participio passato"])("imports/previews/edits/publishes complete %s and exposes one protected attempt", async form => {
  const verb = form === "participio passato" ? "fare" : "andare";
  const s = await setup(impersonalQuiz([verb], [form]), false);
  let d = await getDraftPreview(s.id); expect(d.warnings).toEqual([]); expect(d.data.questions[0].metadata).not.toHaveProperty("person");
  expect((await fixture.client().from("published_revisions").select("id").eq("id", s.id)).data).toEqual([]);
  expect((await saveDraft(s.id, d.version, JSON.stringify(d.data))).success).toBe(true);
  d = await getDraftPreview(s.id); expect(await publish(s.id)).toEqual({ success: true });
  const filters = { family: ["conjugation"], verb: [verb], tense: [form] };
  const a = await startAttempt(fixture.client(), { editionId: s.group, filters }, session); expect(a.questions).toHaveLength(1);
  expect(verifyAttempt(a.envelope, session)).toMatchObject({ revisionId: s.id, filters });
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|explanation|risposta sintetica impersonale/);
  expect((await fixture.client().from("revision_answer_keys").select("*").eq("revision_id", s.id)).error?.code).toBe("42501");
  const report = await exportConjugationCoverage(s.group); expect(report).toMatchObject({ paradigm: "impersonal-single-form", requiredPersons: [], questionCount: 1, coverageComplete: true });
  expect(report.combinations[0]).toMatchObject({ paradigm: "impersonal-single-form", requiredCount: 1, missingPersons: [] });
  for (const [answer, correct] of [[" RISPOSTA  SINTETICA IMPERSONALE ", 1], ["errata", 0]] as const) {
    const result = await submitAttempt({ envelope: a.envelope, answers: [{ questionId: a.questions[0].id, answer }] }, session);
    expect(result).toMatchObject({ total: 1, attempted: 1, correct, percentage: correct * 100 });
    expect(result.items[0]).toMatchObject({ correctAnswers: ["risposta sintetica impersonale"], explanation: "Spiegazione impersonale sintetica protetta." });
  }
  for (const body of [{ envelope: a.envelope, answers: [{ questionId: "forged", answer: "x" }] }, { envelope: a.envelope, answers: [{ questionId: a.questions[0].id, answer: "x" }], score: 100 }]) await expect(submitAttempt(body, session)).rejects.toThrow();
  const retry = await startAttempt(fixture.client(), { editionId: s.group, filters, previousEnvelope: a.envelope }, session);
  expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.questions).toEqual(a.questions);
});
it.each(["missing", "duplicate"])("preserves a valid draft but blocks publication for %s impersonal coverage", async kind => {
  const data = mixedConjugationQuiz();
  if (kind === "missing") data.questions.pop(); else data.questions.push({ ...data.questions.at(-1)!, id: "extra-form" });
  const s = await setup(data, false); expect((await getDraftPreview(s.id)).warnings.some(w => w.message.includes("esattamente una domanda"))).toBe(true);
  expect((await publish(s.id)).success).toBe(false);
  expect((await fixture.db.query("select status from edition_revisions where id=$1", [s.id])).rows[0].status).toBe("draft");
});
it("incrementally adds forms to the existing personal group, preserving exact source rows and explicit publication", async () => {
  const s = await setup(multiConjugationQuiz(["andare", "essere"], ["presente"], 1));
  const old = await getPublishedRevisionPreview(s.id);
  const raw = JSON.stringify(impersonalQuiz(["andare", "essere"]));
  const p = await previewIncremental(s.group, raw, "paste"); expect(p.success).toBe(true); if (!p.success) return;
  expect(p).toMatchObject({ publishable: true, summary: { existing: 12, incoming: 4, total: 16 } });
  const saved = await applyIncremental(s.group, raw, "paste", p.token); expect(saved.success).toBe(true); if (!saved.success) return;
  expect(saved.id).not.toBe(s.id); expect((await getDraftPreview(saved.id)).data.questions.slice(0, 12)).toEqual(s.data.questions);
  expect((await fixture.db.query("select active_revision_id from quiz_editions where id=$1", [s.group])).rows[0].active_revision_id).toBe(s.id);
  expect(await publish(saved.id)).toEqual({ success: true });
  const historical = await getPublishedRevisionPreview(s.id);
  expect(historical).toEqual({ ...old, activeRevisionId: saved.id });
  const a = await startAttempt(fixture.client(), { editionId: s.group, filters: { family: ["conjugation"] } }, session); expect(a.questions).toHaveLength(16);
  expect((await exportConjugationCoverage(s.group)).paradigm).toBe("mixed");
});
it.each([["futuro semplice", 6], ["congiuntivo presente", 6], ["gerundio", 1], ["participio passato", 1]] as const)("trusted mixed start keeps %s at %i questions", async (form, count) => {
  const s = await setup(mixedConjugationQuiz()); const a = await startAttempt(fixture.client(), { editionId: s.group, filters: { verb: ["andare"], tense: [form] } }, session);
  expect(a.questions).toHaveLength(count); const retry = await startAttempt(fixture.client(), { editionId: s.group, filters: a.filters, previousEnvelope: a.envelope }, session);
  expect(retry.attemptId).not.toBe(a.attemptId); if (count > 1) expect(retry.questions.map(q => q.id)).not.toEqual(a.questions.map(q => q.id));
});
it("saves one-question approved history, keeps original grades after correction and isolates other learners", async () => {
  const s = await setup(impersonalQuiz(["andare"], ["gerundio"]));
  const learner = await fixture.identity("student"); client = fixture.client(); expect((await client.auth.signInWithPassword(learner)).error).toBeNull();
  const a = await startAttempt(client, { editionId: s.group, filters: {} }, session, learner.id);
  const input = { envelope: a.envelope, answers: [{ questionId: a.questions[0].id, answer: "risposta sintetica impersonale" }] };
  const grade = await submitAttempt(input, session, undefined, (context, result) => persistAttempt(context, result));
  expect(grade).toMatchObject({ total: 1, correct: 1, percentage: 100, persistence: "saved" });
  const original = await getHistoryDetail(a.attemptId); expect(original?.result).toMatchObject({ total: 1, percentage: 100 }); expect(await getProgress()).toMatchObject({ attempts: 1, total: 1, correct: 1, groups: [expect.objectContaining({ edition_id: s.group, attempts: 1, total: 1, correct: 1 })] });
  const savedRows = async () => ({ attempt: (await fixture.db.query("select to_jsonb(a) row from attempts a where id=$1", [a.attemptId])).rows, answers: (await fixture.db.query("select to_jsonb(a) row from attempt_answers a where attempt_id=$1 order by position", [a.attemptId])).rows });
  const stored = await savedRows();
  client = fixture.client(); await client.auth.signInWithPassword(admin);
  const correction = await createCorrection(s.id, {}); const d = await getDraftPreview(correction.id);
  if (d.data.questions[0].type !== "text-input") throw Error("typed fixture"); d.data.questions[0].acceptedAnswers = ["nuova risposta sintetica"];
  expect((await saveDraft(correction.id, d.version, JSON.stringify(d.data))).success).toBe(true); expect(await publish(correction.id)).toEqual({ success: true });
  expect(await submitAttempt(input, session)).toMatchObject({ correct: 1, percentage: 100 });
  client = fixture.client(); await client.auth.signInWithPassword(learner); expect(await getHistoryDetail(a.attemptId)).toEqual(original);
  expect(await savedRows()).toEqual(stored);
  try {
    await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1", [learner.id]);
    expect(await submitAttempt(input, session, undefined, (context, result) => persistAttempt(context, result))).toMatchObject({ correct: 1, persistence: "ineligible" });
    await expect(getHistoryDetail(a.attemptId)).rejects.toMatchObject({ status: 403 });
    expect(await savedRows()).toEqual(stored);
  } finally { await fixture.db.query("update public.profiles set approval_status='approved' where id=$1", [learner.id]); }
  const other = await fixture.identity("student"); client = fixture.client(); await client.auth.signInWithPassword(other); expect(await getHistoryDetail(a.attemptId)).toBeNull();
  expect(await submitAttempt(input, session, undefined, (context, result) => persistAttempt(context, result))).toMatchObject({ persistence: "ineligible" });
  client = fixture.client(); await client.auth.signInWithPassword(admin);
});
it("database guard and TypeScript agree on supported metadata, contradictions and legacy categories", async () => {
  const cases: Array<[unknown, string | null]> = [
    [{ verb: "andare", tense: "gerundio" }, "conjugation"], [{ verb: "fare", tense: "participio passato" }, "conjugation"],
    [{ verb: "andare", tense: "unknown", person: "io" }, "conjugation"],
    [{ verb: "andare", tense: "Gerundio", person: "tu" }, "conjugation"],
    [{ verb: "andare", tense: "presente", person: "lui/lei" }, "conjugation"],
    [{ category: "articoli" }, "grammar:articoli"],
    ...Object.keys(PRONOUN_SUBJECTS).map(category => [category === "ne" ? { category } : { category, pronounVariant: "io" }, "pronouns"] as [unknown, string]),
    [{ verb: "andare", tense: "gerundio", person: "io" }, null],
    [{ verb: "fare", tense: "participio passato", person: "loro" }, null],
    [{ verb: "andare", tense: "gerundio", person: "impersonal" }, null],
    [{ verb: "andare", tense: "gerundio", person: null }, null],
    [{ verb: "andare", tense: "gerundio", pronounVariant: "io" }, null],
    [{ verb: "andare", tense: "gerundio", category: "ne" }, null],
    [{ tense: "gerundio" }, null], [{ verb: "andare" }, null],
    [{ verb: "", tense: "gerundio" }, null], [{ verb: "   ", tense: "gerundio" }, null],
    [{ verb: 42, tense: "gerundio" }, null], [{ verb: "andare", tense: null }, null],
    [{ verb: "andare", tense: "unknown" }, null], [{ verb: "andare", tense: "presente" }, null],
    [{ verb: "andare", tense: "presente", person: "lui" }, null],
    [{ category: "ne", pronounVariant: "io" }, null],
    [{ category: "direct-unstressed" }, null], [{ category: "direct-stressed", pronounVariant: "loro" }, null],
    [{ category: "articoli", pronounVariant: "io" }, null],
  ];
  for (const [metadata, category] of cases) {
    const parsed = metadataSchemaV1.safeParse(metadata);
    expect(parsed.success ? primaryCategory(parsed.data) : null, JSON.stringify(metadata)).toBe(category);
    expect((await fixture.db.query("select private.question_primary_category($1::jsonb) category", [JSON.stringify(metadata)])).rows[0].category, JSON.stringify(metadata)).toBe(category);
  }
});
it("upgrades a populated legacy guard transactionally without changing rows, privileges or other categories", async () => {
  const previous = readFileSync("supabase/migrations/20261030000000_flexible_groups.sql", "utf8");
  const oldGuard = previous.slice(previous.indexOf("create or replace function private.question_primary_category"), previous.indexOf("-- Atomic draft replacement"));
  const migration = readFileSync("supabase/migrations/20261106000000_impersonal_conjugations.sql", "utf8");
  const state = async () => ({
    rows: (await fixture.db.query(`select md5(coalesce(jsonb_agg(x order by x::text)::text,'')) hash from (
      select jsonb_build_object('table','questions','row',to_jsonb(q)) x from revision_questions q
      union all select jsonb_build_object('table','keys','row',to_jsonb(k)) from revision_answer_keys k
      union all select jsonb_build_object('table','revisions','row',to_jsonb(r)) from edition_revisions r
      union all select jsonb_build_object('table','attempts','row',to_jsonb(a)) from attempts a
      union all select jsonb_build_object('table','answers','row',to_jsonb(a)) from attempt_answers a) t`)).rows,
    guard: (await fixture.db.query("select p.oid, p.proowner,p.proacl::text,p.prosecdef,p.proconfig from pg_proc p where p.oid='private.question_primary_category(jsonb)'::regprocedure")).rows,
    policies: (await fixture.db.query("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname")).rows,
    grants: (await fixture.db.query("select * from information_schema.role_table_grants where table_schema in ('public','private') order by table_schema,table_name,grantee,privilege_type")).rows,
    rls: (await fixture.db.query("select schemaname,tablename,rowsecurity from pg_tables where schemaname in ('public','private') order by 1,2")).rows,
  });
  await fixture.db.query("begin");
  try {
    const before = await state();
    const legacy = (await fixture.db.query("select distinct q.metadata, f.primary_category from revision_questions q join edition_revisions r on r.id=q.revision_id join quiz_editions e on e.id=r.edition_id join quizzes f on f.id=e.quiz_id where f.slug in ('ripasso-sintetico','pronomi','articoli')")).rows;
    expect(new Set(legacy.map(r => r.primary_category))).toEqual(new Set(["conjugation", "pronouns", "grammar:articoli"]));
    await fixture.db.query(oldGuard);
    // Negative control: the pre-enhancement function cannot classify the new contract.
    expect((await fixture.db.query(`select private.question_primary_category('{"verb":"andare","tense":"gerundio"}') category`)).rows[0].category).toBeNull();
    for (const row of legacy) expect((await fixture.db.query("select private.question_primary_category($1) category", [row.metadata])).rows[0].category).toBe(row.primary_category);
    await fixture.db.query(migration);
    expect((await fixture.db.query(`select private.question_primary_category('{"verb":"andare","tense":"gerundio"}') category`)).rows[0].category).toBe("conjugation");
    for (const row of legacy) expect((await fixture.db.query("select private.question_primary_category($1) category", [row.metadata])).rows[0].category).toBe(row.primary_category);
    expect(await state()).toEqual(before);
  } finally { await fixture.db.query("rollback"); }
});
