import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { connect, denied, foundationFixture, generation, member, migrationName, put, question, tables } from "../fixtures/question-storage";

let db: Client;
beforeAll(async () => { db = await connect(); });
afterAll(async () => { await db?.end(); });
beforeEach(async () => { await db.query("begin"); });
afterEach(async () => { await db.query("rollback"); });
const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(",")}]` :
  value !== null && typeof value === "object" ? `{${Object.entries(value).sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b))).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}` : JSON.stringify(value);

it("replays the full migration ledger, adds all private relations and required selective indexes without legacy FK changes", async () => {
  const versions = readdirSync("supabase/migrations").filter(n => n.endsWith(".sql")).sort().map(n => n.split("_")[0]);
  expect((await db.query("select version from supabase_migrations.schema_migrations order by version")).rows.map(r => r.version)).toEqual(versions);
  expect(versions.at(-1)).toBe(migrationName.split("_")[0]);
  expect((await db.query("select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relname=any($1)", [tables])).rows).toHaveLength(12);
  const indexes = (await db.query("select indexname,indexdef from pg_indexes where schemaname='private'")).rows;
  for (const name of ["qs_membership_version_idx", "qs_membership_edition_idx", "qs_membership_verb_idx", "qs_membership_tense_idx", "qs_membership_category_idx", "qs_membership_subtopic_idx", "qs_inventory_page_idx", "qs_import_revision_idx", "revision_storage_source_idx", "qs_filter_label_position_idx", "question_version_keys_edition_idx"]) {
    expect(indexes.find(i => i.indexname === name), name).toBeDefined();
  }
  expect(indexes.find(i => i.indexname === "qs_membership_verb_idx").indexdef).toContain("qs_hash(verb)");
  const fks = (await db.query("select pg_get_constraintdef(oid) definition from pg_constraint where conrelid='public.attempt_answers'::regclass and contype='f'")).rows;
  expect(fks.some(r => r.definition.includes("REFERENCES revision_questions(revision_id, question_id)"))).toBe(true);
  expect(fks.every(r => !r.definition.includes("private."))).toBe(true);
  expect((await db.query("select count(*)::int n from private.revision_storage where revision_id='40000000-0000-4000-8000-000000000001'")).rows[0].n).toBe(0);
  const sql = readFileSync(`supabase/migrations/${migrationName}`, "utf8");
  expect(sql).not.toMatch(/alter\s+table\s+public\..*\b(drop|add\s+constraint)/i);
});

it("matches independent UTF-8 canonical/hash vectors and preserves optional fields, arrays, accents and whitespace", async () => {
  const f = await foundationFixture(db);
  const vectors = [question(), question("quoted", { prompt: 'È «l’amico»?\n\\"\t', explanation: "L’accento è significativo.", acceptedAnswers: [" è  ", "e\u0300", "È"] }),
    question("choice", { type: "multiple-choice", options: [{ id: "b", text: "È" }, { id: "a", text: "e" }], acceptedAnswers: undefined, correctOptionId: "b" })];
  for (const input of vectors) {
    const doc = JSON.parse(JSON.stringify(input));
    const expected = canonical(doc);
    expect((await db.query("select private.qs_canonical($1::jsonb) value", [JSON.stringify(doc)])).rows[0].value).toBe(expected);
    const id = await put(db, f.edition, doc);
    expect((await db.query("select encode(content_hash,'hex') hash from private.question_versions where version_id=$1", [id])).rows[0].hash).toBe(createHash("sha256").update(expected).digest("hex"));
    expect((await db.query("select private.qs_question_document($1) document", [id])).rows[0].document).toEqual(doc);
  }
  await db.query("set constraints all immediate");
});

it("reuses only exact same-group content, preserves IDs, and creates versions for key/order/explanation changes", async () => {
  const f = await foundationFixture(db), other = await foundationFixture(db);
  const first = await put(db, f.edition);
  expect(await put(db, f.edition)).toBe(first);
  const ids = [first, await put(db, other.edition), await put(db, f.edition, question("q2")),
    await put(db, f.edition, question("q1", { acceptedAnswers: ["la"] })),
    await put(db, f.edition, question("q1", { acceptedAnswers: ["lo", "l’"] })),
    await put(db, f.edition, question("q1", { explanation: "Un articolo." }))];
  expect(new Set(ids).size).toBe(ids.length);
  expect(await put(db, f.edition)).toBe(first);
  await db.query("set constraints all immediate");
  await denied(db, "update private.question_versions set prompt=prompt where version_id=$1", [first]);
  await denied(db, "delete from private.question_versions where version_id=$1", [first]);
  await denied(db, "update private.question_version_keys set accepted_answers=accepted_answers where version_id=$1", [first]);
  await denied(db, "delete from private.question_version_keys where version_id=$1", [first]);
});

it("fails closed on an actual hash-lookup collision branch, without aliasing different content", async () => {
  const f = await foundationFixture(db);
  const first = await put(db, f.edition);
  // Owner-only transaction fault injection models the otherwise infeasible
  // SHA-256 collision. The helper replacement and all content roll back.
  const hash = (await db.query("select encode(content_hash,'hex') hash from private.question_versions where version_id=$1", [first])).rows[0].hash;
  await db.query(`create or replace function private.qs_hash(value text) returns bytea language sql immutable strict set search_path='' as 'select decode(''${hash}'',''hex'')'`);
  await denied(db, "select private.qs_put_question($1,$2)", [f.edition, JSON.stringify(question("q1", { acceptedAnswers: ["diversa"] }))]);
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.edition])).rows[0].n).toBe(1);
});

it.each([
  { id: "invalid id" }, { id: "" }, { prompt: "\t\n\u00a0" }, { explanation: "" }, { explanation: null }, { options: null },
  { acceptedAnswers: [] }, { acceptedAnswers: [null] }, { acceptedAnswers: ["\u3000"] }, { acceptedAnswers: [1] },
  { metadata: {} }, { metadata: null }, { metadata: { category: "articoli", unknown: "x" } },
  { metadata: { category: "articoli", subtopic: "Tempo" } }, { metadata: { category: "articoli", person: "io" } },
  { metadata: { category: "preposizioni" } }, { metadata: { category: " articoli" } }, { metadata: { category: 5 } },
  { type: "other" }, { extra: "non ammesso" },
])("rejects invalid version content %j without partial rows", async extra => {
  const f = await foundationFixture(db);
  await denied(db, "select private.qs_put_question($1,$2)", [f.edition, JSON.stringify(question("q1", extra))]);
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.edition])).rows[0].n).toBe(0);
});

it.each([
  { options: [{ id: "a", text: "a" }] },
  { options: [{ id: "a", text: "a" }, { id: "a", text: "b" }] },
  { correctOptionId: "missing" }, { options: [{ id: "a", text: "" }, { id: "b", text: "b" }] },
  { options: [{ id: "a", text: "a", answer: true }, { id: "b", text: "b" }] },
])("rejects invalid option/key relations %j", async extra => {
  const f = await foundationFixture(db);
  const doc = { id: "choice", type: "multiple-choice", prompt: "Scegli.", metadata: { category: "articoli" }, options: [{ id: "a", text: "a" }, { id: "b", text: "b" }], correctOptionId: "a", ...extra };
  await denied(db, "select private.qs_put_question($1,$2)", [f.edition, JSON.stringify(doc)]);
});

it("enforces deferred key presence, matching identifiers, forged-hash denial and version uniqueness for direct owner inserts", async () => {
  const f = await foundationFixture(db);
  await db.query("savepoint missing_key");
  const id = (await db.query(`insert into private.question_versions(edition_id,question_id,type,prompt,metadata,content_hash,hash_version)
    values($1,'missing','text-input','Domanda','{"category":"articoli"}',decode(repeat('00',32),'hex'),1) returning version_id`, [f.edition])).rows[0].version_id;
  await denied(db, "insert into private.question_version_keys(version_id,edition_id,question_id,type,accepted_answers) values($1,$2,'wrong','text-input',array['a'])", [id, f.edition]);
  await denied(db, "set constraints all immediate");
  await db.query("insert into private.question_version_keys(version_id,edition_id,question_id,type,accepted_answers) values($1,$2,'missing','text-input',array['a'])", [id, f.edition]);
  await denied(db, "set constraints all immediate");
  await db.query("rollback to missing_key");
  const valid = await put(db, f.edition);
  await db.query("set constraints all immediate");
  await denied(db, `insert into private.question_version_keys select * from private.question_version_keys where version_id=$1`, [valid], "23505");
  await denied(db, `insert into private.question_versions(edition_id,question_id,type,prompt,metadata,content_hash,hash_version)
    select edition_id,question_id,type,prompt,metadata,content_hash,hash_version from private.question_versions where version_id=$1`, [valid], "23505");
});

it("enforces exact membership group/ID/type/dimensions and allows distinct candidates in one slot", async () => {
  const f = await foundationFixture(db, "versions", "conjugation"), other = await foundationFixture(db, "versions", "conjugation");
  const doc = question("verb-1", { metadata: { verb: "andare", tense: "presente", person: "io" }, acceptedAnswers: ["vado"] });
  const first = await put(db, f.edition, doc), second = await put(db, f.edition, { ...doc, id: "verb-2" });
  await member(db, f.revision, first); await member(db, f.revision, second, 7);
  expect(await generation(db, f.revision)).toBe("2");
  await denied(db, "update private.revision_question_memberships set verb=null where revision_id=$1", [f.revision]);
  await denied(db, "update private.revision_question_memberships set type='multiple-choice' where revision_id=$1", [f.revision]);
  await denied(db, "update private.revision_question_memberships set question_id='wrong' where revision_id=$1", [f.revision]);
  await denied(db, "update private.revision_question_memberships set position=0 where version_id=$1", [second], "23505");
  await denied(db, `insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,verb,tense,person)
    values($1,$2,'verb-1',$3,'text-input',0,'andare','presente','io')`, [other.revision, f.edition, first], "23503");
  await db.query("update private.revision_question_memberships set position=position+10 where revision_id=$1", [f.revision]);
  expect(await generation(db, f.revision)).toBe("3");
  await db.query("update private.revision_question_memberships set position=position where revision_id=$1", [f.revision]);
  expect(await generation(db, f.revision)).toBe("3");
  await db.query("set constraints all immediate");
});

it.each([
  [{ verb: "andare", tense: "presente", person: "io" }, true],
  [{ verb: "andare", tense: "gerundio" }, true],
  [{ verb: "fare", tense: "participio passato" }, true],
  [{ verb: "andare", tense: "imperativo", person: "Lei", polarity: "negative" }, true],
  [{ verb: "andare", tense: "imperativo", person: "lei", polarity: "affirmative" }, false],
  [{ verb: "potere", tense: "imperativo", person: "tu", polarity: "affirmative" }, false],
  [{ verb: "andare", tense: "gerundio", person: "io" }, false],
  [{ verb: "andare", tense: "presente", person: "io", polarity: "negative" }, false],
] as const)("reuses current imperative/personal/impersonal guards %j", async (metadata, valid) => {
  const f = await foundationFixture(db, "versions", "conjugation"), doc = question("paradigm", { metadata });
  if (valid) { await put(db, f.edition, doc); await db.query("set constraints all immediate"); }
  else await denied(db, "select private.qs_put_question($1,$2)", [f.edition, JSON.stringify(doc)]);
});

it("round trips declared filter/value/label order and absent versus empty labels; rejects forged/ambiguous declarations", async () => {
  const f = await foundationFixture(db);
  expect((await db.query("select private.qs_label($1 collate \"C\") label", ["E\u0300\u00a0  FACILE"])).rows[0].label).toBe("è facile");
  await db.query("insert into private.revision_filter_definitions values($1,'subtopic',4,'Sottoargomenti',true),($1,'category',1,'Categoria',false)", [f.revision]);
  await db.query(`insert into private.revision_filter_values(revision_id,filter_key,value,position,display_label,label_position) values
    ($1,'subtopic','tempo',2,'Tempo',1),($1,'subtopic','luogo',0,'Luogo',0)`, [f.revision]);
  expect((await db.query("select value,display_label,label_position from private.revision_filter_values where revision_id=$1 order by position", [f.revision])).rows).toEqual([
    { value: "luogo", display_label: "Luogo", label_position: "0" }, { value: "tempo", display_label: "Tempo", label_position: "1" }]);
  await denied(db, "insert into private.revision_filter_values(revision_id,filter_key,value,position) values($1,'subtopic','__unassigned',3)", [f.revision]);
  await denied(db, "insert into private.revision_filter_values(revision_id,filter_key,value,value_hash,position) values($1,'subtopic','modo',decode(repeat('00',32),'hex'),3)", [f.revision]);
  await db.query("savepoint labels");
  await db.query("insert into private.revision_filter_values(revision_id,filter_key,value,position,display_label,label_position) values($1,'subtopic','modo',3,'TEMPO',2)", [f.revision]);
  await denied(db, "set constraints all immediate");
  await db.query("rollback to labels");
  await db.query("delete from private.revision_filter_values where revision_id=$1", [f.revision]);
  expect((await db.query("select labels_present from private.revision_filter_definitions where revision_id=$1 and filter_key='subtopic'", [f.revision])).rows).toEqual([{ labels_present: true }]);
  await db.query("set constraints all immediate");
});

it("invalidates summaries/validation on content, declaration, header and pointer changes and refuses forged ready states", async () => {
  const f = await foundationFixture(db);
  await db.query(`insert into private.revision_summaries values($1,0,'v1',0,0,'independent',decode(repeat('01',32),'hex'),true)`, [f.revision]);
  await db.query("insert into private.revision_validation(revision_id,generation,rule_version,status) values($1,0,'v1','running')", [f.revision]);
  await db.query("insert into private.revision_filter_definitions values($1,'category',0,'Categoria',false)", [f.revision]);
  expect(await generation(db, f.revision)).toBe("1");
  expect((await db.query("select complete,generation from private.revision_summaries where revision_id=$1", [f.revision])).rows).toEqual([{ complete: false, generation: "1" }]);
  expect((await db.query("select status from private.revision_validation where revision_id=$1", [f.revision])).rows).toEqual([{ status: "failed" }]);
  await db.query("update public.edition_revisions set title='Titolo nuovo' where id=$1", [f.revision]);
  expect(await generation(db, f.revision)).toBe("2");
  await db.query("update public.edition_revisions set import_origin='Fonte nuova' where id=$1", [f.revision]);
  expect(await generation(db, f.revision)).toBe("3");
  await db.query("update public.quiz_editions set visibility='archived' where id=$1", [f.edition]);
  expect(await generation(db, f.revision)).toBe("4");
  await denied(db, "update private.revision_storage set state='ready',verified_count=0,verified_digest=decode(repeat('00',32),'hex'),verified_at=now() where revision_id=$1", [f.revision]);
  await denied(db, "update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revision]);
  await denied(db, "insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'old',0,'text-input','Testo','{\"category\":\"articoli\"}')", [f.revision]);
  await denied(db, "update private.revision_storage set backend='legacy' where revision_id=$1", [f.revision]);
});

it("derives bounded inventory/block hashes and retains incomplete coverage counts for later validation", async () => {
  const f = await foundationFixture(db, "versions", "conjugation");
  const verb = "verbo".repeat(1000);
  const version = await put(db, f.edition, question("wide", { metadata: { verb, tense: "gerundio" } }));
  await member(db, f.revision, version);
  await db.query("insert into private.revision_inventory(revision_id,dimension,value,generation,question_count) values($1,'verb',$2,1,1)", [f.revision, verb]);
  const hash = (await db.query("select encode(value_hash,'hex') hash from private.revision_inventory where revision_id=$1", [f.revision])).rows[0].hash;
  expect(hash).toBe(createHash("sha256").update(verb).digest("hex"));
  await db.query(`insert into private.revision_slot_counts(revision_id,block_kind,block_key,slot_key,generation,candidate_count,required_count)
    values($1,'impersonal-single-form',$2,'single',1,2,1),($1,'personal-six-person',$3,'io',1,0,1)`, [f.revision, JSON.stringify([verb, "gerundio", null]), JSON.stringify([verb, "presente", null])]);
  expect((await db.query("select candidate_count from private.revision_slot_counts where revision_id=$1 order by block_kind", [f.revision])).rows).toEqual([{ candidate_count: "2" }, { candidate_count: "0" }]);
  await denied(db, "update private.revision_slot_counts set block_hash=decode(repeat('00',32),'hex') where revision_id=$1", [f.revision]);
  await denied(db, "update private.revision_slot_counts set required_count=2 where revision_id=$1 and block_kind='impersonal-single-form'", [f.revision]);
  await denied(db, `insert into private.revision_slot_counts(revision_id,block_kind,block_key,slot_key,generation,candidate_count,required_count)
    values($1,'pronouns','[null]','io',1,1,1)`, [f.revision]);
  await db.query("set constraints all immediate");
});

it("preserves immutable receipts and account erasure-compatible audit references", async () => {
  const f = await foundationFixture(db);
  const actor = (await db.query("insert into auth.users(id) values(gen_random_uuid()) returning id")).rows[0].id;
  await db.query(`insert into private.import_batches(edition_id,operation_id,revision_id,actor_id,action,raw_sha256,request_sha256,origin,base_generation,result_generation,inserted_count)
    values($1,gen_random_uuid(),$2,$3,'append',decode(repeat('01',32),'hex'),decode(repeat('02',32),'hex'),'test sintetico',0,0,0)`, [f.edition, f.revision, actor]);
  await db.query("insert into private.revision_validation(revision_id,generation,rule_version,status,initiated_by) values($1,0,'v1','running',$2)", [f.revision, actor]);
  await denied(db, "update private.import_batches set inserted_count=1 where revision_id=$1", [f.revision]);
  await denied(db, "delete from private.import_batches where revision_id=$1", [f.revision]);
  await db.query("delete from auth.users where id=$1", [actor]);
  expect((await db.query("select actor_id from private.import_batches where revision_id=$1", [f.revision])).rows).toEqual([{ actor_id: null }]);
  expect((await db.query("select initiated_by from private.revision_validation where revision_id=$1", [f.revision])).rows).toEqual([{ initiated_by: null }]);
  await db.query("set constraints all immediate");
});

it("protects active copy sources and prevents deleting another group's independently owned versions", async () => {
  const source = await foundationFixture(db), destination = await foundationFixture(db);
  const a = await put(db, source.edition), b = await put(db, destination.edition);
  expect(a).not.toBe(b);
  await db.query("update private.revision_storage set source_revision_id=$1,source_generation=0 where revision_id=$2", [source.revision, destination.revision]);
  await denied(db, "delete from public.edition_revisions where id=$1", [source.revision]);
  await denied(db, "update private.revision_storage set source_revision_id=null where revision_id=$1", [destination.revision]);
  await denied(db, "delete from public.quiz_editions where id=$1", [source.edition], "23503");
  expect((await db.query("select version_id from private.question_versions where edition_id=$1", [destination.edition])).rows).toEqual([{ version_id: b }]);
  await db.query("set constraints all immediate");
});
