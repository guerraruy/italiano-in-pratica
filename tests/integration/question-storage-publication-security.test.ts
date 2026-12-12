import type { Client } from "pg";
import { fixture as legacyFixture } from "../fixtures/question-storage-backfill";
import { beforeAll, afterAll, expect, it } from "vitest";
import { certCall, certify, fixture, publishInput, connect, identity } from "../fixtures/question-storage-publication";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let db: Client;
beforeAll(async () => { db = await connect(); await identity(db); });
afterAll(async () => { await db?.end(); });

it("serves only published native subtopic labels to anonymous readers", async () => {
 const { subtopicQuiz } = await import("../fixtures/subtopics");
 const f = await fixture(db, subtopicQuiz(true), "grammar:preposizioni");
 const sql = "select public.qs_inventory_page($1,'subtopic',$2) data";
 await db.query("begin");
 try {
  await db.query("set local role anon");
  await expect(db.query(sql, [f.groupId, ""])).rejects.toMatchObject({ code: "P0002" });
 } finally { await db.query("rollback"); }
 expect(await certify(db, f)).toBe("complete");
 await certCall(db, "publish", publishInput(f));
 await db.query("begin");
 try {
  await db.query("set local role anon");
  const all = (await db.query(sql, [f.groupId, ""])).rows[0].data;
  expect(all).toEqual({ values: ["__unassigned", "luogo", "tempo"], publicationToken: f.revisionId,
   labels: ["Senza sottoargomento", "Preposizioni di luogo", "Preposizioni di tempo"], nextValue: null });
  const result = (await db.query(sql, [f.groupId, "DI TEM"])).rows[0].data;
  expect(result).toEqual({ values: ["tempo"], labels: ["Preposizioni di tempo"], publicationToken: f.revisionId, nextValue: null });
  const second = (await db.query("select public.qs_inventory_page($1,'subtopic','','__unassigned',1,$2) data", [f.groupId, f.revisionId])).rows[0].data;
  expect(second).toEqual({ values: ["luogo"], labels: ["Preposizioni di luogo"], publicationToken: f.revisionId, nextValue: "luogo" });
  await expect(db.query("select display_label from private.revision_filter_values where revision_id=$1", [f.revisionId]))
   .rejects.toMatchObject({ code: "42501" });
 } finally { await db.query("rollback"); }
});

it('keeps legacy labels on the active publication and rejects stale inventory pages', async () => {
    const f = await legacyFixture(db);
    const inventory = "select public.qs_inventory_page($1,'subtopic',$2,$3,1,$4) result";
    await db.query(`update public.edition_revisions set filters='[{"key":"subtopic","label":"Sottoargomenti",
        "values":["uno","due"],"labels":[{"value":"due","label":"Nuova etichetta"}]}]' where id=$1`, [f.draft]);
    expect((await db.query(inventory, [f.edition, 'nuova', null, f.revision])).rows[0].result)
        .toEqual({ values: [], labels: [], publicationToken: f.revision, nextValue: null });
    expect((await db.query("select public.qs_inventory_page($1,'category') result", [f.edition])).rows[0].result)
        .toEqual({ values: ['articoli'], publicationToken: f.revision, nextValue: null });
    const labelSearch = await db.query(inventory, [f.edition, 'COND', null, f.revision]);
    expect(labelSearch.rows[0].result).toEqual({ values: ['due'], labels: ['Secondo'], publicationToken: f.revision, nextValue: null });
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.draft]);
    await db.query("update public.quiz_editions set active_revision_id=$1 where id=$2", [f.draft, f.edition]);
    await expect(db.query(inventory, [f.edition, '', 'due', f.revision])).rejects.toMatchObject({ code: '40001' });
    expect((await db.query(inventory, [f.edition, '%', null, f.draft])).rows[0].result.values).toEqual([]);
    expect((await db.query(inventory, [f.edition, '', null, f.draft])).rows[0].result)
        .toEqual({ values: ['due'], labels: ['Nuova etichetta'], publicationToken: f.draft, nextValue: 'due' });
    expect((await db.query(inventory, [f.edition, '', 'due', f.draft])).rows[0].result)
        .toEqual({ values: ['uno'], labels: ['Uno'], publicationToken: f.draft, nextValue: null });
});

it("keeps every private operation/table default denied, with only narrow closed public wrappers", async () => {
 for (const role of ["anon", "authenticated", "service_role"]) {
  for (const name of ["qs_cert_begin", "qs_cert_page", "qs_cert_attest", "qs_publish"]) {
   expect((await db.query("select has_function_privilege($1,$2,'execute') allowed", [role, `private.${name}(jsonb)`])).rows[0].allowed).toBe(false);
  }
  for (const name of ["question_versions", "question_version_keys", "revision_inventory", "certification_progress", "certification_pages", "publication_receipts"]) {
   expect((await db.query("select has_table_privilege($1,$2,'select,insert,update,delete') allowed", [role, `private.${name}`])).rows[0].allowed).toBe(false);
   expect((await db.query("select relrowsecurity from pg_class where oid=$1::regclass", [`private.${name}`])).rows[0].relrowsecurity).toBe(true);
  }
 }
 for (const name of ["qs_begin_validation", "qs_publish", "qs_recover", "qs_validate_page"]) await expect(db.query(`select public.${name}('{}')`)).rejects.toMatchObject({ code: "55000" });
 const routines = (await db.query("select proname,proconfig from pg_proc where pronamespace='private'::regnamespace and proname in ('qs_cert_begin','qs_cert_page','qs_cert_attest','qs_publish')")).rows;
 expect(routines).toHaveLength(4);
 expect(routines.every(r => r.proconfig.includes('search_path=""') && r.proconfig.includes('lock_timeout=5s') && r.proconfig.includes('statement_timeout=60s'))).toBe(true);
});

it("requires a real transaction intent beyond a certificate and rejects forged/stale generations", async () => {
 const f = await fixture(db); expect(await certify(db, f)).toBe("complete");
 await db.query("begin");
 try {
  await db.query("set local role authenticated");
  await expect(db.query("insert into private.publication_receipts(revision_id) values($1)", [f.revisionId])).rejects.toMatchObject({ code: "42501" });
 } finally { await db.query("rollback"); }
 await expect(db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revisionId])).rejects.toMatchObject({ code: expect.stringMatching(/^(23514|42501)$/) });
 await expect(db.query("update public.quiz_editions set active_revision_id=$1,visibility='published' where id=$2", [f.revisionId, f.groupId])).rejects.toMatchObject({ code: "23514" });
 await expect(certCall(db, "publish", { ...publishInput(f), generation: f.generation + 1 })).rejects.toMatchObject({ code: "40001" });
 await expect(certCall(db, "publish", { ...publishInput(f), ruleVersion: "invented" })).rejects.toMatchObject({ code: "22023" });
 await certCall(db, "publish", publishInput(f));
 expect((await db.query("select private.qs_publication_intent($1) allowed", [f.revisionId])).rows[0].allowed).toBe(false);
 await expect(db.query("update private.revision_summaries set complete=false where revision_id=$1", [f.revisionId])).rejects.toMatchObject({ code: "23514" });
});

it("checks all real account states, revocation, initiator erasure and public answer secrecy", async () => {
 const auth = await openAdminAuthFixture();
 try {
  const f = await fixture(db);
  for (const role of ["student", "admin"]) for (const status of ["pending", "approved", "rejected", "suspended", "unverified"]) {
   const actor = await auth.identity(role, status === "unverified" ? "approved" : status);
   const client = auth.client(); expect((await client.auth.signInWithPassword(actor)).error).toBeNull();
   if (status === "unverified") await auth.db.query("update auth.users set email_confirmed_at=null where id=$1", [actor.id]);
   const approved = role === "admin" && status === "approved";
   const wrapper = await client.rpc("qs_begin_validation", { input: { revisionId: f.revisionId } });
   expect(wrapper.error?.code).toBe(approved ? "55000" : "42501");
   await identity(db, actor.id);
   if (!approved) await expect(certCall(db, "begin", { revisionId: f.revisionId, generation: f.generation, activeRevisionId: null })).rejects.toMatchObject({ code: "42501" });
   else {
    expect(await certify(db, f)).toBe("complete");
    await auth.db.query("update public.profiles set approval_status='suspended' where id=$1", [actor.id]);
    await expect(certCall(db, "publish", publishInput(f))).rejects.toMatchObject({ code: "42501" });
    await identity(db);
    await expect(certCall(db, "publish", publishInput(f))).rejects.toMatchObject({ code: "42501" });
   }
  }
  await identity(db);
  const g = await fixture(db); expect(await certify(db, g)).toBe("complete"); await certCall(db, "publish", publishInput(g));
  await db.query("begin");
  try {
   await db.query("set local role anon");
   const values = (await db.query("select public.qs_inventory_page($1,'category') data", [g.groupId])).rows[0].data;
   expect(JSON.stringify(values)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_digest/);
   await expect(db.query("select * from private.question_version_keys")).rejects.toMatchObject({ code: "42501" });
  } finally { await db.query("rollback"); }
 } finally { await identity(db); await auth.close(); }
});
