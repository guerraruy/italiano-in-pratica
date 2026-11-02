import { GET as coverageGET } from "@/app/api/admin/editions/[id]/coverage/route";
import { exportConjugationCoverage } from "@/lib/admin/coverage";
import * as lifecycleModule from "@/lib/admin/edition-lifecycle";
import * as coverageModule from "@/lib/admin/coverage";
import * as incrementalModule from "@/lib/admin/incremental";
import { validateQuizJson } from "@/lib/validation/import-schema";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, conjugationQuiz, pronounQuiz, expandedPool } from "@/tests/fixtures/import-schema";
import { saveImport, getDraftPreview, getPublishedRevisionPreview } from "@/lib/admin/import";
import { previewIncremental, applyIncremental } from "@/lib/admin/incremental";
import { publishDraft } from "@/lib/admin/publication";
import { saveDraft } from "@/lib/admin/editor";
import { POST } from "@/app/api/admin/editions/[id]/incremental/route";
import { startAttempt } from "@/lib/attempts/start";
import { submitAttempt } from "@/lib/attempts/submit";
import { newAnonymousSession } from "@/lib/attempts/envelope";
import type { QuizImportV1 } from "@/lib/validation/import-schema";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
const raw = JSON.stringify;
function addition(data = basicQuiz(), suffix = "new") { const next = structuredClone(data); next.questions.forEach(q => { q.id += `-${suffix}`; }); return next; }
async function setup(data = basicQuiz(), published = false) {
  data = structuredClone(data); data.quiz.slug = `incremental-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(raw(data), "new-edition", "paste"); if (!saved.success) throw Error("Fixture failed");
  const draft = await getDraftPreview(saved.id);
  if (published) expect(await publishDraft(saved.id, { version: draft.version, activeRevisionId: null })).toEqual({ success: true });
  return { id: saved.id, group: draft.editionId, data };
}
async function preview(group: string, data: QuizImportV1) {
  const result = await previewIncremental(group, raw(data), "paste"); if (!result.success) throw Error(raw(result)); return result;
}
async function append(group: string, data: QuizImportV1) {
  const p = await preview(group, data); const saved = await applyIncremental(group, raw(data), "paste", p.token);
  if (!saved.success) throw Error(raw(saved)); return { id: saved.id, preview: p };
}
async function publish(id: string) { const d = await getDraftPreview(id); return publishDraft(id, { version: d.version, activeRevisionId: d.activeRevisionId }); }
const request = (group: string, body: string, operation = "preview", token = "", origin = "http://localhost") => new NextRequest(`http://localhost/api/admin/editions/${group}/incremental`, {
  method: "POST", headers: { origin, "content-type": "application/json", "x-import-operation": operation, "x-import-source": "paste", "x-import-token": token }, body,
});
beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); client = fixture.client(); await client.auth.signInWithPassword(admin); });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`, [slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
it("previews without writes, appends to the same draft preserving every old question/key row, and records private provenance", async () => {
  const s = await setup(); const incoming = addition(); const before = await getDraftPreview(s.id);
  const rows = async () => (await fixture.db.query("select to_jsonb(q) q,to_jsonb(k) k from revision_questions q join revision_answer_keys k using(revision_id,question_id) where revision_id=$1 order by q.position", [s.id])).rows;
  const originals = await rows(); const p = await preview(s.group, incoming);
  expect(await getDraftPreview(s.id)).toEqual(before); expect(p.summary).toMatchObject({ existing: 2, incoming: 2, total: 4 });
  const response = await POST(request(s.group, raw(incoming), "confirm", p.token), { params: Promise.resolve({ id: s.group }) }); expect(response.status).toBe(201);
  expect((await response.json()).id).toBe(s.id); const after = await getDraftPreview(s.id);
  expect(after.data.questions).toEqual([...before.data.questions, ...incoming.questions]); expect((await rows()).slice(0, 2)).toEqual(originals);
  expect(after.fingerprint).toBe(before.fingerprint); expect(after.data.edition).toEqual(before.data.edition);
  const audit = (await fixture.db.query("select incremental_imports from edition_revisions where id=$1", [s.id])).rows[0].incremental_imports;
  expect(audit).toEqual([expect.objectContaining({ origin: "paste", fingerprint: p.fingerprint, count: 2, actor: admin.id })]);
  const guest = fixture.client(); expect((await guest.from("edition_revisions").select("incremental_imports").eq("id", s.id)).error).not.toBeNull();
});
it("creates a correction and appends atomically, preserves immutable source/history and original signed grading after publication", async () => {
  const s = await setup(basicQuiz(), true); const original = await getPublishedRevisionPreview(s.id);
  const session = newAnonymousSession(); const attempt = await startAttempt(fixture.client(), { editionId: s.group, filters: {} }, session);
  const incoming = addition(); const saved = await append(s.group, incoming); expect(saved.id).not.toBe(s.id);
  const draft = await getDraftPreview(saved.id); expect(draft.audit.sourceRevisionId).toBe(s.id); expect(draft.activeRevisionId).toBe(s.id);
  expect(draft.data.questions).toEqual([...s.data.questions, ...incoming.questions]); expect(await getPublishedRevisionPreview(s.id)).toEqual(original);
  expect(await publish(saved.id)).toEqual({ success: true });
  expect((await startAttempt(fixture.client(), { editionId: s.group, filters: {} }, session)).questions).toHaveLength(4);
  const responses = attempt.questions.map(q => { const key = s.data.questions.find(k => k.id === q.id)!; return { questionId: q.id, answer: key.type === "text-input" ? key.acceptedAnswers[0] : key.correctOptionId }; });
  const grade = await submitAttempt({ envelope: attempt.envelope, answers: responses }, session); expect(grade.correct).toBe(2);
  expect((await getPublishedRevisionPreview(s.id)).data).toEqual(original.data);
});
it("rejects existing/repeated IDs, invalid metadata/answers and cross-category input with no changes", async () => {
  const s = await setup(); const before = await getDraftPreview(s.id);
  for (const incoming of [s.data, { ...addition(), questions: [addition().questions[0], addition().questions[0]] }, addition(conjugationQuiz())]) {
    const response = await POST(request(s.group, raw(incoming)), { params: Promise.resolve({ id: s.group }) }); expect(response.status).toBe(422);
  }
  const bad = addition(); Object.assign(bad.questions[0], { correctOptionId: "missing" }); expect((await previewIncremental(s.group, raw(bad), "paste")).success).toBe(false);
  expect(await getDraftPreview(s.id)).toEqual(before);
});
it("rolls back a late key failure including newly copied correction and metadata", async () => {
  const s = await setup(basicQuiz(), true); const p = await preview(s.group, addition()); const invalid = structuredClone(p.data);
  Object.assign(invalid.questions[invalid.questions.length - 1], { acceptedAnswers: [] });
  const result = await client.rpc("append_quiz_questions", { group_id: s.group, expected_group_version: p.group.updated_at,
    expected_active_revision: s.id, target_id: s.id, expected_target_version: p.target.version, use_draft: false,
    base_document: p.target.data, merged_document: invalid, origin: "paste", fingerprint: p.fingerprint });
  expect(result.error?.code).toBe("23514"); expect((await fixture.db.query("select id from edition_revisions where edition_id=$1", [s.group])).rows).toEqual([{ id: s.id }]);
  expect((await getPublishedRevisionPreview(s.id)).data).toEqual(s.data);
});
it("rejects stale/retried and concurrent imports, editor changes, direct key changes, and ambiguous drafts", async () => {
  const s = await setup(); const incoming = addition(); const p = await preview(s.group, incoming);
  const results = await Promise.allSettled([applyIncremental(s.group, raw(incoming), "paste", p.token), applyIncremental(s.group, raw(incoming), "paste", p.token)]);
  expect(results.filter(r => r.status === "fulfilled" && r.value.success)).toHaveLength(1);
  const again = await previewIncremental(s.group, raw(incoming), "paste"); expect(again.success).toBe(false);
  const next = addition(basicQuiz(), "next"); const stale = await preview(s.group, next); const d = await getDraftPreview(s.id);
  await saveDraft(s.id, d.version, raw(d.data)); await expect(applyIncremental(s.group, raw(next), "paste", stale.token)).rejects.toMatchObject({ status: 409 });
  const direct = await preview(s.group, next); await fixture.db.query("update revision_answer_keys set explanation='Modifica diretta' where revision_id=$1", [s.id]);
  await expect(applyIncremental(s.group, raw(next), "paste", direct.token)).rejects.toMatchObject({ status: 409 });
  const imported = await saveImport(raw(s.data), "draft-revision", "paste"); expect(imported.success).toBe(true);
  await expect(previewIncremental(s.group, raw(next), "paste")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("più bozze") });
});
it("publication between preview and confirmation rejects a stale target without a competing correction", async () => {
  const s = await setup(); const incoming = addition(); const p = await preview(s.group, incoming); await publish(s.id);
  await expect(applyIncremental(s.group, raw(incoming), "paste", p.token)).rejects.toMatchObject({ status: 409 });
  expect((await fixture.db.query("select id from edition_revisions where edition_id=$1", [s.group])).rows).toEqual([{ id: s.id }]);
});
it("merges verb and tense filters, allows incomplete drafts, blocks gaps, then publishes complete expansion and exposes accurate public filters/counts", async () => {
  const s = await setup(conjugationQuiz(), true);
  await append(s.group, addition(conjugationQuiz(["essere", "avere"])));
  const draftId = (await fixture.db.query("select id from edition_revisions where edition_id=$1 and status='draft'", [s.group])).rows[0].id;
  expect((await getDraftPreview(draftId)).data.questions).toHaveLength(18); expect(await publish(draftId)).toEqual({ success: true });
  const tense = addition(conjugationQuiz(), "imperfetto"); tense.filters[1].values = ["imperfetto"]; tense.questions.forEach(q => { q.metadata!.tense = "imperfetto"; });
  const incomplete = await append(s.group, tense); expect(incomplete.preview.publishable).toBe(false); expect(incomplete.preview.warnings).toHaveLength(12);
  expect((await publish(incomplete.id)).success).toBe(false);
  const missing = addition(conjugationQuiz(["essere", "avere"]), "imperfetto-resto"); missing.filters[1].values = ["imperfetto"]; missing.questions.forEach(q => { q.metadata!.tense = "imperfetto"; });
  await append(s.group, missing); const final = await getDraftPreview(incomplete.id); expect(final.warnings).toEqual([]); expect(final.data.questions).toHaveLength(36);
  expect(await publish(incomplete.id)).toEqual({ success: true });
  const publicRows = await fixture.client().from("published_revisions").select("filters").eq("id", incomplete.id).single();
  expect(publicRows.data?.filters).toEqual(final.data.filters);
  const started = await startAttempt(fixture.client(), { editionId: s.group, filters: { family: ["conjugation"], verb: ["andare", "essere", "avere"], tense: ["passato prossimo", "imperfetto"] } }, newAnonymousSession());
  expect(started.questions).toHaveLength(36); expect(JSON.stringify(started)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
});
it.each([undefined, "one-per-slot", "all-questions"] as const)("pronoun additions preserve policy %s, unequal counts and existing independent import", async policy => {
  const base = expandedPool(pronounQuiz(), 3); if (policy) base.edition.settings.questionSelection = policy;
  const s = await setup(base); const incoming = addition(pronounQuiz()); incoming.questions.push({ ...incoming.questions[0], id: "extra-unequal" });
  const appended = await append(s.group, incoming); expect((await getDraftPreview(s.id)).data.edition.settings).toEqual(base.edition.settings);
  expect(appended.preview.summary).toMatchObject({ existing: 96, incoming: 33, total: 129 }); expect(await publish(s.id)).toEqual({ success: true });
  const attempt = await startAttempt(fixture.client(), { editionId: s.group, filters: { family: ["pronouns"] } }, newAnonymousSession()); expect(attempt.questions).toHaveLength(policy === "all-questions" ? 129 : 32);
  // Full independent import remains a distinct group, not an implicit append.
  const independent = structuredClone(base); independent.quiz = s.data.quiz; independent.edition.number = 2;
  const saved = await saveImport(raw(independent), "new-edition", "paste"); expect(saved.success).toBe(true);
  if (saved.success) expect((await getDraftPreview(saved.id)).data.questions).toHaveLength(96);
});
it("requires live verified approved admin at route and direct RPC; enforces origin/body limits/private responses", async () => {
  const s = await setup(); const original = client;
  const params = { params: Promise.resolve({ id: s.group }) };
  client = fixture.client(); expect((await POST(request(s.group, "{"), params)).status).toBe(401);
  for (const [role, status, verified] of [["student", "approved", true], ["admin", "pending", true], ["admin", "rejected", true], ["admin", "suspended", true], ["admin", "approved", false]] as const) {
    const identity = await fixture.identity(role, status); client = fixture.client(); await client.auth.signInWithPassword(identity);
    if (!verified) await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [identity.id]);
    expect((await POST(request(s.group, "{"), params)).status).toBe(403);
    expect((await client.rpc("append_quiz_questions", { group_id: s.group, expected_group_version: new Date().toISOString(), expected_active_revision: null,
      target_id: s.id, expected_target_version: new Date().toISOString(), use_draft: true, base_document: {}, merged_document: {}, origin: "paste", fingerprint: "a".repeat(64) })).error?.code).toBe("42501");
  }
  client = original;
  expect((await POST(request(s.group, "{}", "preview", "", "https://evil.invalid"), params)).status).toBe(403);
  expect((await POST(request(s.group, " ".repeat(2097153)), params)).status).toBe(413);
  expect((await POST(request(s.group, "{}", "confirm"), params)).status).toBe(400);
  const ok = await POST(request(s.group, raw(addition())), params); expect(ok.status).toBe(200); expect(ok.headers.get("cache-control")).toBe("private, no-store");
});

it("exports an allowlisted complete published manifest with no question text, keys or private data", async () => {
  const s = await setup(conjugationQuiz(), true);
  await client.from("quiz_editions").update({ display_name: "Coniugazioni — Risposta scritta" }).eq("id", s.group);
  const before = await getPublishedRevisionPreview(s.id);
  const from = vi.spyOn(client, "from");
  let response;
  try {
    response = await coverageGET(new Request(`http://localhost/api/admin/editions/${s.group}/coverage`), { params: Promise.resolve({ id: s.group }) });
    expect(from.mock.calls.map(([table]) => table)).not.toContain("revision_answer_keys");
    expect(from.mock.calls.map(([table]) => table)).not.toContain("attempts");
    expect(from.mock.calls.map(([table]) => table)).not.toContain("edition_lifecycle_metadata");
  } finally { from.mockRestore(); }
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("content-disposition")).toBe(`attachment; filename="copertura-${s.group}-r1-pubblicata.json"`);
  expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  const report = await response.json();
  expect(Object.keys(report).sort()).toEqual(["format", "formatVersion", "group", "sourceRevision", "paradigm", "requiredPersons", "coverageScope", "advertisedFilters", "verbs", "tenses", "combinations", "questionCount", "coverageComplete"].sort());
  expect(report).toMatchObject({ format: "italiano-in-pratica/conjugation-coverage", formatVersion: 1,
    group: { id: s.group, name: "Coniugazioni — Risposta scritta", category: "conjugation" },
    sourceRevision: { id: s.id, number: 1, status: "published", updatedAt: before.version },
    requiredPersons: ["io", "tu", "lui/lei", "noi", "voi", "loro"], verbs: ["andare"], tenses: ["passato prossimo"], questionCount: 6, coverageComplete: true });
  expect(report.combinations).toEqual([{ verb: "andare", tense: "passato prossimo", personCounts: { io: 1, tu: 1, "lui/lei": 1, noi: 1, voi: 1, loro: 1 },
    coveredPersons: ["io", "tu", "lui/lei", "noi", "voi", "loro"], missingPersons: [], questionCount: 6, complete: true }]);
  expect(raw(report)).not.toMatch(/prompt|acceptedAnswers|correctOptionId|explanation|fingerprint|edited_by|actor|email|token|password|import_origin|sono andato/);
  expect(validateQuizJson(raw(report), { mode: "draft" }).success).toBe(false);
  expect(await getPublishedRevisionPreview(s.id)).toEqual(before);
});
it("prefers the existing correction draft and never combines draft and published coverage", async () => {
  const s = await setup(conjugationQuiz(), true);
  const a = await append(s.group, addition(conjugationQuiz(["essere", "avere"])));
  const report = await exportConjugationCoverage(s.group);
  expect(report.sourceRevision).toMatchObject({ id: a.id, status: "draft", number: 2 });
  expect(report.questionCount).toBe(18); expect(report.verbs).toEqual(["andare", "essere", "avere"]);
  expect((await getPublishedRevisionPreview(s.id)).data.questions).toHaveLength(6);
  const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
  expect(response.headers.get("content-disposition")).toContain("-r2-bozza.json");
});
it("exports missing advertised combinations and actual person alternatives in incomplete drafts, while publication remains blocked", async () => {
  const s = await setup(conjugationQuiz(["andare", "essere"]));
  const incoming = addition(conjugationQuiz(), "partial-tense"); incoming.filters[1].values = ["imperfetto"]; incoming.questions.forEach(q => { q.metadata!.tense = "imperfetto"; });
  const saved = await append(s.group, incoming);
  const report = await exportConjugationCoverage(s.group); expect(report.questionCount).toBe(18); expect(report.coverageComplete).toBe(false);
  expect(report.combinations).toHaveLength(4); expect(report.combinations.find(c => c.verb === "essere" && c.tense === "imperfetto"))
    .toMatchObject({ questionCount: 0, missingPersons: ["io", "tu", "lui/lei", "noi", "voi", "loro"], complete: false });
  expect(saved.preview.coverage).toMatchObject({ beforeQuestionCount: 12, afterQuestionCount: 18, completeCombinations: 3, incompleteCombinations: 1 });
  expect((await publish(s.id)).success).toBe(false);
  const incomplete = conjugationQuiz(); incomplete.questions.pop(); incomplete.questions.push({ ...incomplete.questions[0], id: "extra-io" });
  const slot = await setup(incomplete); const slots = await exportConjugationCoverage(slot.group);
  expect(slots.combinations[0]).toMatchObject({ questionCount: 6, personCounts: { io: 2, loro: 0 }, missingPersons: ["loro"] });
  expect((await publish(slot.id)).success).toBe(false);
});
it("rejects ambiguous drafts, unsupported groups and source edits during export without downloadable data", async () => {
  const s = await setup(conjugationQuiz()); const before = await getDraftPreview(s.id);
  const originalSource = incrementalModule.getGroupWorkingSource;
  let calls = 0;
  const spy = vi.spyOn(incrementalModule, "getGroupWorkingSource").mockImplementation(async id => {
    const source = await originalSource(id);
    if (++calls === 2) await saveDraft(s.id, before.version, raw(before.data));
    return source;
  });
  try {
    const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
    expect(response.status).toBe(409); expect(response.headers.has("content-disposition")).toBe(false);
  } finally { spy.mockRestore(); }
  await saveImport(raw(s.data), "draft-revision", "paste");
  await expect(exportConjugationCoverage(s.group)).rejects.toMatchObject({ status: 409 });
  for (const data of [basicQuiz(), pronounQuiz()]) {
    const other = await setup(data); const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: other.group }) });
    expect(response.status).toBe(422); expect(await response.text()).toContain("solo per i gruppi di coniugazione"); expect(response.headers.has("content-disposition")).toBe(false);
  }
});
it("denies anonymous, student, unapproved and unverified admins for coverage downloads", async () => {
  const s = await setup(conjugationQuiz()); const original = client;
  const get = () => coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
  try {
    client = fixture.client(); expect((await get()).status).toBe(401);
    for (const [role, status, verified] of [["student", "approved", true], ["student", "pending", true], ["admin", "pending", true], ["admin", "rejected", true], ["admin", "suspended", true], ["admin", "approved", false]] as const) {
      const identity = await fixture.identity(role, status); client = fixture.client(); await client.auth.signInWithPassword(identity);
      if (!verified) await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [identity.id]);
      const denied = await get(); expect(denied.status).toBe(403); expect(await denied.text()).not.toMatch(/conjugation-coverage|personCounts|sourceRevision/);
    }
  } finally { client = original; }
});
it("exports every metadata page beyond the API's 1,000-row limit", async () => {
  const s = await setup(expandedPool(conjugationQuiz(), 170));
  const report = await exportConjugationCoverage(s.group); expect(report.questionCount).toBe(1020);
  expect(Object.values(report.combinations[0].personCounts)).toEqual([170, 170, 170, 170, 170, 170]);
}, 15000);

it("atomically appends exactly 30 questions to six existing present-tense questions, then publishes all six complete pairs", async () => {
  const initial = conjugationQuiz(); initial.filters[1].values = ["presente"];
  initial.questions.forEach(q => { q.metadata!.tense = "presente"; });
  const s = await setup(initial, true), original = await getPublishedRevisionPreview(s.id);
  const incoming = conjugationQuiz(["andare", "essere", "avere"]);
  incoming.filters[1].values = ["presente", "imperfetto"];
  incoming.questions.forEach(q => { q.metadata!.tense = "presente"; });
  incoming.questions.push(...incoming.questions.map(q => ({ ...q, id: `${q.id}-imperfetto`, metadata: { ...q.metadata!, tense: "imperfetto" } })));
  incoming.questions = incoming.questions.filter(q => !initial.questions.some(old => old.id === q.id));
  expect(incoming.questions).toHaveLength(30);
  const p = await preview(s.group, incoming);
  expect(p.summary).toMatchObject({ existing: 6, incoming: 30, total: 36 });
  expect(p.coverage).toMatchObject({ complete: true, completeCombinations: 6, incompleteCombinations: 0 });
  expect(p.coverage!.combinations.filter(c => c.origin === "existing")).toHaveLength(1);
  expect(p.coverage!.combinations.filter(c => c.origin === "added")).toHaveLength(5);
  expect(p.publishable).toBe(true);
  const saved = await applyIncremental(s.group, raw(incoming), "paste", p.token); expect(saved.success).toBe(true); if (!saved.success) return;
  const draft = await getDraftPreview(saved.id); expect(draft.data.questions.slice(0, 6)).toEqual(initial.questions);
  expect(draft.data.questions).toHaveLength(36); expect(await getPublishedRevisionPreview(s.id)).toEqual(original);
  const manifest = await exportConjugationCoverage(s.group);
  expect(manifest).toMatchObject({ sourceRevision: { id: saved.id, status: "draft" }, questionCount: 36, coverageComplete: true });
  expect(manifest.verbs).toEqual(["andare", "essere", "avere"]); expect(manifest.tenses).toEqual(["presente", "imperfetto"]);
  expect(manifest.combinations).toHaveLength(6); expect(manifest.combinations.every(c => c.complete && c.questionCount === 6 && c.missingPersons.length === 0)).toBe(true);
  expect(await publish(saved.id)).toEqual({ success: true });
  expect((await exportConjugationCoverage(s.group)).sourceRevision).toMatchObject({ id: saved.id, status: "published" });
});

it("returns a safe JSON server error without attachment headers when coverage generation fails", async () => {
  const s = await setup(conjugationQuiz());
  const spy = vi.spyOn(incrementalModule, "getGroupWorkingSource").mockRejectedValue(new Error("private diagnostic"));
  try {
    const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
    expect(response.status).toBe(503); expect(response.headers.has("content-disposition")).toBe(false);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.text()).toContain("Impossibile esportare la copertura");
  } finally { spy.mockRestore(); }
});

it("diagnoses the observed missing module export without leaking it publicly, and recovers with the current export", async () => {
  const s = await setup(conjugationQuiz());
  const missingExport = vi.spyOn(lifecycleModule, "getEditionMetadata").mockImplementation(() => {
    throw new TypeError("getEditionMetadata is not a function");
  });
  const diagnostic = vi.spyOn(coverageModule, "logCoverageFailure").mockImplementation(() => {});
  try {
    const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Impossibile esportare la copertura. Riapri il gruppo e riprova." });
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ type: "TypeError", status: 503, shapeError: "getEditionMetadata is not a function" }));
  } finally { missingExport.mockRestore(); diagnostic.mockRestore(); }
  const healthy = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
  expect(healthy.status).toBe(200); expect((await healthy.json()).sourceRevision.id).toBe(s.id);
});
it("exports the real seed-shaped working correction with empty filters and five alternatives per person", async () => {
  const data = expandedPool(conjugationQuiz(), 5); data.filters = [];
  const s = await setup(data, true);
  const { data: draftId, error } = await client.rpc("create_quiz_correction", { source_id: s.id });
  expect(error).toBeNull();
  const response = await coverageGET(new Request("http://localhost"), { params: Promise.resolve({ id: s.group }) });
  expect(response.status).toBe(200);
  const manifest = await response.json();
  expect(manifest.sourceRevision).toMatchObject({ id: draftId, number: 2, status: "draft" });
  expect(manifest.questionCount).toBe(30);
  expect(manifest.combinations).toHaveLength(1);
  expect(manifest.combinations[0]).toMatchObject({ questionCount: 30, complete: true, personCounts: { io: 5, tu: 5, "lui/lei": 5, noi: 5, voi: 5, loro: 5 } });
});
