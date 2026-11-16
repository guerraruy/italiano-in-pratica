import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { beforeAll, afterAll, expect, it } from "vitest";
import { batch, call, connect, draft, emptyGroup, generation, identity, question, rows } from "../fixtures/question-storage-imports";
import { basicQuiz } from "../fixtures/import-schema";
let db: Client;
beforeAll(async () => { db = await connect(); await identity(db); });
afterAll(async () => { await db?.end(); });

it("imports bounded batches preserving accepted answers, memberships and source order with no publication evidence", async () => {
  const f = await draft(db);
  const first = await call(db, "apply", batch(f, [question("a"), question("b")]));
  const second = await call(db, "apply", batch({ ...f, generation: first.generation }, [question("c")]));
  expect(second.inserted).toBe(1);
  expect((await rows(db, f.revisionId)).map(r => [r.question_id, r.position])).toEqual([["a", 0], ["b", 1], ["c", 2]]);
  expect((await db.query("select accepted_answers from private.question_version_keys where edition_id=$1", [f.groupId])).rows.every(r => JSON.stringify(r.accepted_answers) === JSON.stringify(["l’", "lo"]))).toBe(true);
  expect((await db.query("select backend,state,verified_digest from private.revision_storage where revision_id=$1", [f.revisionId])).rows[0]).toMatchObject({ backend: "versions", state: "copying", verified_digest: null });
  expect((await db.query("select active_revision_id from public.quiz_editions where id=$1", [f.groupId])).rows[0].active_revision_id).toBeNull();
});

it("returns the original receipt after a lost ACK and later generations; rejects changed intent and cross-actor replay", async () => {
  const f = await draft(db), input = batch(f);
  const first = await call(db, "apply", input);
  await call(db, "apply", batch({ ...f, generation: first.generation }, [question("q2")]));
  const g = await generation(db, f.revisionId);
  expect(await call(db, "apply", input)).toEqual({ ...first, replayed: true });
  expect(await generation(db, f.revisionId)).toBe(g);
  await expect(call(db, "apply", { ...input, questions: [question("changed")] })).rejects.toMatchObject({ code: "40001" });
  expect(await rows(db, f.revisionId)).toHaveLength(2);
});

it("rolls back duplicate IDs and a failure after a version/key insert; retry has no partial receipt", async () => {
  const f = await draft(db), input = batch(f, [question("duplicate"), question("duplicate")]);
  await expect(call(db, "apply", input)).rejects.toMatchObject({ code: "23505" });
  expect(await rows(db, f.revisionId)).toEqual([]);
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.groupId])).rows[0].n).toBe(0);
  const first = await call(db, "apply", batch(f));
  await expect(call(db, "apply", batch({ ...f, generation: first.generation }))).rejects.toMatchObject({ code: "23505" });
  const g = await generation(db, f.revisionId);
  await db.query("begin");
  await call(db, "apply", batch({ ...f, generation: Number(g) }, [question("interrupted")]));
  await db.query("rollback");
  expect(await rows(db, f.revisionId)).toHaveLength(1);
  expect(await generation(db, f.revisionId)).toBe(g);
});

it("creates immutable key-only versions and reuses exact reversion without moving question order", async () => {
  const f = await draft(db), q = question();
  await call(db, "apply", batch(f, [q]));
  const initial = (await rows(db, f.revisionId))[0];
  const edit = async (content: ReturnType<typeof question>, version: string) => call(db, "apply", batch({ ...f, generation: Number(await generation(db, f.revisionId)) }, [], { action: "edit", questions: [{ id: q.id, expectedVersion: version, question: content }] }));
  await edit(question(q.id, { acceptedAnswers: ["nuova", "è", "e’"] }), initial.version_id);
  const changed = (await rows(db, f.revisionId))[0];
  expect(changed.version_id).not.toBe(initial.version_id);
  await edit(q, changed.version_id);
  expect((await rows(db, f.revisionId))[0]).toEqual(initial);
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.groupId])).rows[0].n).toBe(2);
});

it("resumes paged independent forks and replays a committed cursor without executing the next page", async () => {
  const source = await draft(db);
  await call(db, "apply", batch(source, [question("a"), question("b"), question("c")]));
  const groupId = await emptyGroup(db), op = randomUUID();
  const input = { groupId, sourceId: source.revisionId, activeRevisionId: null, operationId: op };
  const start = await call(db, "begin", input);
  expect(await call(db, "begin", input)).toMatchObject({ revisionId: start.revisionId, replayed: true });
  let progress = start;
  while (progress.state !== "complete") {
    const page = { revisionId: start.revisionId, step: progress.step, limit: 1 };
    progress = await call(db, "copy", page);
    const before = await rows(db, start.revisionId);
    expect(await call(db, "copy", page)).toMatchObject({ step: progress.step, replayed: true });
    expect(await rows(db, start.revisionId)).toEqual(before);
  }
  expect((await rows(db, start.revisionId)).map(r => [r.question_id, r.position])).toEqual([["a", 0], ["b", 1], ["c", 2]]);
  expect((await rows(db, start.revisionId)).map(r => r.version_id)).not.toEqual((await rows(db, source.revisionId)).map(r => r.version_id));
});

it("detects edits to a mutable fork source and refuses appends to an incomplete fork", async () => {
  const source = await draft(db);
  const result = await call(db, "apply", batch(source));
  const groupId = await emptyGroup(db);
  const start = await call(db, "begin", { groupId, sourceId: source.revisionId, activeRevisionId: null, operationId: randomUUID() });
  await expect(call(db, "apply", batch({ groupId, revisionId: start.revisionId, generation: 0 }))).rejects.toMatchObject({ code: "40001" });
  await call(db, "apply", batch({ ...source, generation: result.generation }, [question("source-change")]));
  await expect(call(db, "copy", { revisionId: start.revisionId, step: 0 })).rejects.toMatchObject({ code: "40001" });
});

it("pages protected questions by row and bytes, literal prefixes and exact filters; rejects stale generations", async () => {
  const f = await draft(db);
  const result = await call(db, "apply", batch(f, [question("a"), question("b"), question("c")]));
  const page = async (extra = {}) => (await db.query("select public.qs_preview_page($1) result", [{ revisionId: f.revisionId, generation: result.generation, limit: 2, ...extra }])).rows[0].result;
  const first = await page();
  expect(first.items.map((x: { question: { id: string } }) => x.question.id)).toEqual(["a", "b"]);
  expect((await page({ after: first.after })).items.map((x: { question: { id: string } }) => x.question.id)).toEqual(["c"]);
  expect((await page({ search: "%" })).items).toEqual([]);
  expect((await page({ search: "b", filters: { category: "articoli" } })).items).toHaveLength(1);
  await expect(page({ generation: 0 })).rejects.toMatchObject({ code: "40001" });
});

it("serializes competing imports: one generation wins and an identical concurrent delivery replays", async () => {
  const f = await draft(db), other = await connect(); await identity(other);
  try {
    const input = batch(f);
    const equal = await Promise.all([call(db, "apply", input), call(other, "apply", input)]);
    expect(equal.map(x => x.replayed).sort()).toEqual([false, true]);
    const next = { ...f, generation: Number(await generation(db, f.revisionId)) };
    const races = await Promise.allSettled([call(db, "apply", batch(next, [question("x")])), call(other, "apply", batch(next, [question("y")]))]);
    expect(races.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(races.filter(r => r.status === "rejected")).toMatchObject([{ reason: { code: "40001" } }]);
  } finally { await other.end(); }
});

it("preserves declaration order and rejects new mandatory dimensions missing in existing questions", async () => {
  const f = await draft(db);
  const result = await call(db, "apply", batch(f, [question("a", { metadata: { category: "articoli", subtopic: "zeta" } })], { filters: [{ key: "subtopic", label: "Argomento", values: ["zeta", "alfa"], labels: [{ value: "zeta", label: "Ultimo" }, { value: "alfa", label: "Primo" }] }] }));
  expect((await db.query("select value from private.revision_filter_values where revision_id=$1 order by position", [f.revisionId])).rows.map(r => r.value)).toEqual(["zeta", "alfa"]);
  await expect(call(db, "apply", batch({ ...f, generation: result.generation }, [question("duplicate-value")], { filters: [{ key: "subtopic", label: "Argomento", values: ["zeta", "zeta"] }] }))).rejects.toMatchObject({ code: "23514" });
  await expect(call(db, "apply", batch({ ...f, generation: result.generation }, [question("conflicting-label")], { filters: [{ key: "subtopic", label: "Argomento", values: ["zeta"], labels: [{ value: "zeta", label: "Diverso" }] }] }))).rejects.toMatchObject({ code: "23514" });
  await expect(call(db, "apply", batch({ ...f, generation: result.generation }, [question("bad")], { filters: [{ key: "person", label: "Persona", values: ["io"] }] }))).rejects.toMatchObject({ code: "23514" });
  expect(await rows(db, f.revisionId)).toHaveLength(1);
});

async function declaredValues(revisionId: string, key: string) {
  return (await db.query("select value from private.revision_filter_values where revision_id=$1 and filter_key=$2 order by position", [revisionId, key])).rows.map(r => r.value);
}

it("deduplicates inferred verb and tense values for a real six-person append and exact retry", async () => {
  const f = await draft(db, "conjugation");
  const persons = ["io", "tu", "lui/lei", "noi", "voi", "loro"];
  const conjugations = (prefix: string, verb: string) => persons.map((person, i) => question(`${prefix}-${i}`, {
    metadata: { verb, tense: "presente", person }, acceptedAnswers: ["forma sintetica", "forma d’esempio", "forma d'esempio"],
  }));
  const seed = await call(db, "apply", batch(f, conjugations("base", "verbo-base"), { filters: [
    { key: "verb", label: "Verbo", values: ["verbo-base"] }, { key: "tense", label: "Tempo", values: ["presente"] },
  ] }));
  const questions = conjugations("aggiunta", "verbo-nuovo");
  const input = batch({ ...f, generation: seed.generation }, questions);
  const result = await call(db, "apply", input);
  expect(result).toMatchObject({ inserted: 6, replayed: false });
  expect(await declaredValues(f.revisionId, "verb")).toEqual(["verbo-base", "verbo-nuovo"]);
  expect(await declaredValues(f.revisionId, "tense")).toEqual(["presente"]);
  const membership = await rows(db, f.revisionId);
  expect(membership.slice(6).map(r => [r.question_id, r.position])).toEqual(questions.map((q, i) => [q.id, i + 6]));
  const stored = (await db.query("select private.qs_question_document(version_id) question from private.revision_question_memberships where revision_id=$1 and position>=6 order by position", [f.revisionId])).rows.map(r => r.question);
  expect(stored).toEqual(questions);
  const g = await generation(db, f.revisionId);
  expect(await call(db, "apply", input)).toEqual({ ...result, replayed: true });
  expect(await rows(db, f.revisionId)).toEqual(membership);
  expect(await generation(db, f.revisionId)).toBe(g);
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.groupId])).rows[0].n).toBe(12);
});

it("preserves exact first-occurrence order independently for multiple inferred verbs and tenses", async () => {
  const f = await draft(db, "conjugation");
  const seed = await call(db, "apply", batch(f, [question("seed", { metadata: { verb: "verbo-base", tense: "presente", person: "io" } })], { filters: [
    { key: "verb", label: "Verbo", values: ["verbo-base"] }, { key: "tense", label: "Tempo", values: ["presente"] },
  ] }));
  const pairs = [["verbo-zeta", "imperfetto"], ["verbo-alfa", "futuro semplice"], ["verbo-zeta", "imperfetto"], ["Verbo-zeta", "passato prossimo"], ["verbo-alfa", "futuro semplice"]];
  const incoming = pairs.map(([verb, tense], i) => question(`ordered-${i}`, { metadata: { verb, tense, person: "io" } }));
  await call(db, "apply", batch({ ...f, generation: seed.generation }, incoming));
  expect(await declaredValues(f.revisionId, "verb")).toEqual(["verbo-base", "verbo-zeta", "verbo-alfa", "Verbo-zeta"]);
  expect(await declaredValues(f.revisionId, "tense")).toEqual(["presente", "imperfetto", "futuro semplice", "passato prossimo"]);
  expect((await rows(db, f.revisionId)).slice(1).map(r => r.question_id)).toEqual(incoming.map(q => q.id));
});

it("accepts repeated inferred category/subtopic values but atomically rejects authored duplicates", async () => {
  const f = await draft(db);
  const seed = await call(db, "apply", batch(f, [question("seed", { metadata: { category: "articoli", subtopic: "iniziale" } })], { filters: [
    { key: "category", label: "Categoria", values: ["articoli"] }, { key: "subtopic", label: "Argomento", values: ["iniziale"] },
  ] }));
  const incoming = ["zeta", "alfa", "zeta", "beta", "alfa"].map((subtopic, i) => question(`generic-${i}`, { metadata: { category: "articoli", subtopic } }));
  const result = await call(db, "apply", batch({ ...f, generation: seed.generation }, incoming));
  expect(await declaredValues(f.revisionId, "category")).toEqual(["articoli"]);
  expect(await declaredValues(f.revisionId, "subtopic")).toEqual(["iniziale", "zeta", "alfa", "beta"]);
  const before = await rows(db, f.revisionId), g = await generation(db, f.revisionId);
  const beforeVersions = (await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.groupId])).rows[0].n;
  for (const filter of [{ key: "category", label: "Categoria", values: ["articoli", "articoli"] }, { key: "subtopic", label: "Argomento", values: ["zeta", "zeta"] }]) {
    const invalid = batch({ ...f, generation: result.generation }, [question(`authored-${filter.key}`, { metadata: { category: "articoli", subtopic: "zeta" } })], { filters: [filter] });
    await expect(call(db, "apply", invalid)).rejects.toMatchObject({ code: "23514" });
    expect(await rows(db, f.revisionId)).toEqual(before);
    expect(await generation(db, f.revisionId)).toBe(g);
    expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.groupId])).rows[0].n).toBe(beforeVersions);
    expect((await db.query("select count(*)::int n from private.import_batches where edition_id=$1 and operation_id=$2", [f.groupId, invalid.operationId])).rows[0].n).toBe(0);
  }
});

it("copies a certified same-group published source by memberships only, preserving both question types and declarations", async () => {
  const { fixture, copyRevision, certify, finish } = await import("../fixtures/question-storage-backfill");
  const { install: installHelpers } = await import("../../scripts/question-storage/tool");
  // Existing source-parity helpers are owner-only and installed only here.
  await installHelpers(db);
  const source = await fixture(db);
  await db.query("delete from public.edition_revisions where id=$1", [source.draft]);
  await copyRevision(db, source.revision);
  await finish(db, await certify(db, source.revision));
  await identity(db);
  const before = (await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [source.edition])).rows[0].n;
  const input = { groupId: source.edition, sourceId: source.revision, activeRevisionId: source.revision, operationId: randomUUID() };
  let progress = await call(db, "begin", input);
  const target = progress.revisionId;
  while (progress.state !== "complete") progress = await call(db, "copy", { revisionId: target, step: progress.step, limit: 1 });
  expect(await rows(db, target)).toEqual(await rows(db, source.revision));
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [source.edition])).rows[0].n).toBe(before);
  const filters = (await db.query("select value,display_label,label_position::int from private.revision_filter_values where revision_id=$1 order by position", [target])).rows;
  expect(filters).toEqual([{ value: "uno", display_label: "Primo", label_position: 1 }, { value: "due", display_label: "Secondo", label_position: 0 }]);
  expect((await db.query("select active_revision_id from public.quiz_editions where id=$1", [source.edition])).rows[0].active_revision_id).toBe(source.revision);
});

it("bounds content pages and exports by bytes without dropping large accepted content", async () => {
  const f = await draft(db);
  const result = await call(db, "apply", batch(f, [question("a", { prompt: "a".repeat(300000) }), question("b", { prompt: "b".repeat(300000) }), question("c", { prompt: "c".repeat(300000) })]));
  const input = { revisionId: f.revisionId, generation: result.generation, limit: 100 };
  const first = (await db.query("select public.qs_preview_page($1) result", [input])).rows[0].result;
  expect(first.items).toHaveLength(1); expect(first.after).toBe(0);
  const part = (await db.query("select public.qs_export_part($1) result", [input])).rows[0].result;
  expect(part.document.questions).toHaveLength(1); expect(part.document.questions[0].prompt).toHaveLength(300000);
  expect(Buffer.byteLength(JSON.stringify(part))).toBeLessThan(2097152);
  expect(JSON.stringify(part)).not.toMatch(/version_id|accepted_answers|content_hash/);
  const next = (await db.query("select public.qs_export_part($1) result", [{ ...input, after: part.after }])).rows[0].result;
  expect(next.document.questions[0].id).toBe("b");
});

it("accepts small synthetic conjugation batches spanning twelve form groups and keeps complete validation unclaimed", async () => {
  const f = await draft(db, "conjugation");
  const personal = ["presente", "passato prossimo", "imperfetto", "trapassato prossimo", "futuro semplice", "futuro anteriore", "condizionale presente", "congiuntivo presente", "congiuntivo imperfetto"];
  const questions = personal.flatMap((tense, n) => ["io", "tu", "lui/lei", "noi", "voi", "loro"].map((person, i) => question(`p-${n}-${i}`, { metadata: { verb: "verbo-sintetico", tense, person }, acceptedAnswers: ["forma sintetica", "forma d’esempio", "forma d'esempio"] })))
    .concat(["gerundio", "participio passato"].map((tense, n) => question(`i-${n}`, { metadata: { verb: "verbo-sintetico", tense } })))
    .concat(["affirmative", "negative"].flatMap((polarity, p) => ["tu", "Lei", "noi", "voi"].map((person, i) => question(`imp-${p}-${i}`, { metadata: { verb: "verbo-sintetico", tense: "imperativo", polarity, person } }))));
  const first = await call(db, "apply", batch(f, questions.slice(0, 5)));
  const result = await call(db, "apply", batch({ ...f, generation: first.generation }, questions.slice(5)));
  expect(await rows(db, f.revisionId)).toHaveLength(64);
  const coverage = (await db.query("select public.qs_admin_metadata($1) result", [{ revisionId: f.revisionId, generation: result.generation, kind: "coverage", limit: 2 }])).rows[0].result;
  expect(coverage.items).toHaveLength(2); expect(coverage.afterKey).not.toBeNull();
  const next = (await db.query("select public.qs_admin_metadata($1) result", [{ revisionId: f.revisionId, generation: result.generation, kind: "coverage", afterKey: coverage.afterKey, limit: 2 }])).rows[0].result;
  expect(next.items[0].block).not.toEqual(coverage.items[0].block);
  expect((await db.query("select count(*)::int n from private.revision_validation where revision_id=$1", [f.revisionId])).rows[0].n).toBe(0);
});

it("reports duplicate IDs and normalized prompt warnings with original incoming paths in bounded slices", async () => {
  const f = await draft(db);
  const result = await call(db, "apply", batch(f, [question("exists", { prompt: "\uFEFFÈ L’AMICA\u00A0" })]));
  const report = (await db.query("select public.qs_check_batch($1) result", [{ revisionId: f.revisionId, generation: result.generation, offset: 100,
    questions: [question("exists"), question("distinct", { prompt: "è l’amica" })] }])).rows[0].result;
  expect(report.errors).toMatchObject([{ path: "questions[100].id" }]);
  expect(report.warnings).toMatchObject([{ path: "questions[101].prompt" }]);
  expect(await rows(db, f.revisionId)).toHaveLength(1);
});

it("retains the ordinary legacy import, full draft edit and append contracts under the approved admin role", async () => {
  const document = basicQuiz(); document.quiz.slug = `legacy-${randomUUID()}`;
  await identity(db); await db.query("begin");
  try {
    await db.query("set local role authenticated");
    const id = (await db.query("select public.import_quiz_draft($1,'new-edition','paste',$2) id", [document, "ab".repeat(32)])).rows[0].id;
    const info = (await db.query("select r.updated_at::text version,r.edition_id,e.updated_at::text group_version from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where r.id=$1", [id])).rows[0];
    document.questions[0].prompt += " Nota sintetica.";
    await db.query("select public.save_quiz_draft($1,$2,$3)", [id, info.version, document]);
    const current = (await db.query("select updated_at::text version from public.edition_revisions where id=$1", [id])).rows[0];
    const merged = { ...document, questions: [...document.questions, ...document.questions.map(q => ({ ...q, id: q.id + "-new" }))] };
    await db.query("select public.append_quiz_questions($1,$2,null,$3,$4,true,$5,$6,'paste',$7)", [info.edition_id, info.group_version, id, current.version, document, merged, "cd".repeat(32)]);
    expect((await db.query("select count(*)::int n from public.revision_questions where revision_id=$1", [id])).rows[0].n).toBe(4);
  } finally { await db.query("rollback"); }
});
