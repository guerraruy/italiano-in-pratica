import type { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { connect, connection, foundationFixture, generation, member, put, question } from "../fixtures/question-storage";

let db: Client, peer: Client;
beforeAll(async () => { db = await connect(); peer = connection(); await peer.connect(); });
afterAll(async () => { await peer?.query("rollback"); await db?.query("rollback"); await peer?.end(); await db?.end(); });

it("serializes competing writers under the group lock with finite timeout, then reuses exactly one committed version", async () => {
  const f = await foundationFixture(db);
  await db.query("begin"); await peer.query("begin");
  try {
    const id = await put(db, f.edition);
    await peer.query("set local lock_timeout='250ms'");
    await expect(peer.query("select id from public.quiz_editions where id=$1 for update", [f.edition])).rejects.toMatchObject({ code: "55P03" });
    await peer.query("rollback");
    await db.query("commit");
    expect(await put(peer, f.edition)).toBe(id);
    expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.edition])).rows[0].n).toBe(1);
  } finally { await db.query("rollback"); await peer.query("rollback"); }
});

it("serializes child edits against parent publication checks and rejects closed-backend publication after the lock is released", async () => {
  const f = await foundationFixture(db), id = await put(db, f.edition);
  await db.query("begin"); await member(db, f.revision, id);
  try {
    await peer.query("begin"); await peer.query("set local lock_timeout='250ms'");
    await expect(peer.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revision])).rejects.toMatchObject({ code: "55P03" });
    await peer.query("rollback"); await db.query("commit");
    await expect(peer.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revision])).rejects.toMatchObject({ code: "23514" });
    expect((await db.query("select status from public.edition_revisions where id=$1", [f.revision])).rows[0].status).toBe("draft");
  } finally { await db.query("rollback"); await peer.query("rollback"); }
});

it("rolls back failed content/key/member transactions with no half version or generation, and rejects stale derived generations", async () => {
  const f = await foundationFixture(db);
  await db.query("begin");
  const id = await put(db, f.edition);
  await member(db, f.revision, id);
  await expect(db.query("insert into private.revision_inventory(revision_id,dimension,value,generation,question_count) values($1,'category','articoli',0,1)", [f.revision])).rejects.toMatchObject({ code: "40001" });
  await db.query("rollback");
  expect(await generation(db, f.revision)).toBe("0");
  expect((await db.query("select count(*)::int n from private.question_versions where edition_id=$1", [f.edition])).rows[0].n).toBe(0);
  expect((await db.query("select count(*)::int n from private.question_version_keys where edition_id=$1", [f.edition])).rows[0].n).toBe(0);
  expect((await db.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1", [f.revision])).rows[0].n).toBe(0);
});

it("preserves legacy publication while freezing its companion memberships and declarations afterwards", async () => {
  await db.query("begin");
  try {
    const f = await foundationFixture(db, "legacy"), id = await put(db, f.edition);
    await member(db, f.revision, id);
    await db.query("insert into private.revision_filter_definitions values($1,'category',0,'Categoria',false)", [f.revision]);
    await db.query("insert into private.revision_summaries values($1,2,'v1',1,1,'independent',decode(repeat('01',32),'hex'),true)", [f.revision]);
    await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      values($1,'q1',0,'text-input','Scrivi l’articolo.','{"category":"articoli"}')`, [f.revision]);
    await db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers) values($1,'q1','text-input',array['lo'])", [f.revision]);
    await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [f.revision]);
    await db.query("update public.quiz_editions set active_revision_id=$1,visibility='published' where id=$2", [f.revision, f.edition]);
    for (const sql of ["update private.revision_question_memberships set position=3 where revision_id=$1", "delete from private.revision_question_memberships where revision_id=$1", "delete from private.revision_filter_definitions where revision_id=$1", "update private.revision_summaries set complete=false where revision_id=$1"]) {
      await db.query("savepoint immutable");
      await expect(db.query(sql, [f.revision])).rejects.toMatchObject({ code: "23514" });
      await db.query("rollback to immutable");
    }
    await db.query("set constraints all immediate");
    expect(await put(db, f.edition, question())).toBe(id);
  } finally { await db.query("rollback"); }
});
