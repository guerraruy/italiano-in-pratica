import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
import { multiConjugationQuiz } from "./conjugation-multi";

/** Entirely synthetic, disposable 100 × 10 × 6 revision; guards live in openAdminAuthFixture. */
export async function openRevisionCapacityFixture() {
  const fixture = await openAdminAuthFixture();
  const quizId = randomUUID(), editionId = randomUUID(), revisionId = randomUUID();
  const verbs = Array.from({ length: 100 }, (_, i) => `verbo sintetico ${String(i).padStart(3, "0")}`);
  const tenses = Array.from({ length: 10 }, (_, i) => `tempo sintetico ${i}`);
  const data = multiConjugationQuiz(verbs, tenses, 1);
  const slug = `revision-capacity-${randomUUID()}`;
  async function close() {
    try {
      await fixture.db.query("begin");
      await fixture.db.query("set local session_replication_role='replica'");
      for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from public.${table} where revision_id=$1`, [revisionId]);
      await fixture.db.query("delete from public.edition_revisions where id=$1", [revisionId]);
      await fixture.db.query("delete from public.quiz_editions where id=$1", [editionId]);
      await fixture.db.query("delete from public.quizzes where id=$1", [quizId]);
      await fixture.db.query("commit");
    } catch (error) { await fixture.db.query("rollback"); throw error; }
    finally { await fixture.close(); }
  }
  try {
    await fixture.db.query("begin");
    await fixture.db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Coniugazioni sintetiche — capacità','conjugation')", [quizId, slug]);
    await fixture.db.query("insert into public.quiz_editions(id,quiz_id,number,display_name) values($1,$2,1,'Gruppo sintetico')", [editionId, quizId]);
    await fixture.db.query("insert into public.edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,'Gruppo sintetico',$3,$4)", [revisionId, editionId, data.edition.settings, JSON.stringify(data.filters)]);
    const rows = data.questions.map((q, position) => {
      if (q.type !== "text-input") throw new Error("Expected synthetic text questions");
      return { question_id: q.id, position, type: q.type, prompt: q.prompt, metadata: q.metadata, accepted_answers: q.acceptedAnswers, explanation: q.explanation };
    });
    const payload = JSON.stringify(rows);
    await fixture.db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
      select $1,question_id,position,type,prompt,metadata from jsonb_to_recordset($2::jsonb)
      as q(question_id text,position integer,type text,prompt text,metadata jsonb)`, [revisionId, payload]);
    await fixture.db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation)
      select $1,question_id,type,accepted_answers,explanation from jsonb_to_recordset($2::jsonb)
      as q(question_id text,type text,accepted_answers text[],explanation text)`, [revisionId, payload]);
    await fixture.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [revisionId]);
    await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revisionId, editionId]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); await close(); throw error; }
  return { slug, revisionId, verbs, tenses, close };
}
