import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
import { multiConjugationQuiz } from "./conjugation-multi";

/** Owner-managed, disposable test content, guarded to 55421/55422 by the fixture. */
export async function openConjugationFixture(missing?: "pair" | "person") {
  const fixture = await openAdminAuthFixture();
  const quizId = randomUUID(), editionId = randomUUID(), revisionId = randomUUID();
  const data = multiConjugationQuiz();
  if (missing) data.questions = data.questions.filter(q => !(q.metadata!.verb === "andare" && q.metadata!.tense === "imperfetto"
    && (missing === "pair" || q.metadata!.person === "loro")));
  data.quiz.slug = `conjugation-multi-${randomUUID()}`;
  async function close() {
    try {
      await fixture.db.query("begin");
      await fixture.db.query("set local session_replication_role='replica'");
      for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from public.${table} where revision_id=$1`, [revisionId]);
      await fixture.db.query("delete from public.edition_revisions where id=$1", [revisionId]);
      await fixture.db.query("delete from public.quiz_editions where id=$1", [editionId]);
      await fixture.db.query("delete from public.quizzes where id=$1", [quizId]);
      await fixture.db.query("commit");
    } finally { await fixture.close(); }
  }
  try {
    await fixture.db.query("begin");
    await fixture.db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,$3,'conjugation')", [quizId, data.quiz.slug, data.quiz.title]);
    await fixture.db.query("insert into public.quiz_editions(id,quiz_id,number,display_name) values($1,$2,1,$3)", [editionId, quizId, data.edition.title]);
    await fixture.db.query("insert into public.edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,'Gruppo 1',$3,$4)", [revisionId, editionId, data.edition.settings, JSON.stringify(data.filters)]);
    for (const [position, q] of data.questions.entries()) {
      if (q.type !== "text-input") throw new Error("Expected synthetic typed questions.");
      await fixture.db.query("insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,$2,$3,$4,$5,$6)", [revisionId, q.id, position, q.type, q.prompt, q.metadata]);
      await fixture.db.query("insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation) values($1,$2,$3,$4,$5)", [revisionId, q.id, q.type, q.acceptedAnswers, q.explanation]);
    }
    await fixture.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [revisionId]);
    await fixture.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revisionId, editionId]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); await close(); throw error; }
  return { ...fixture, data, editionId, revisionId, close };
}
