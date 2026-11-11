import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
import { subtopicQuiz } from "./subtopics";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import type { QuizImportV1 } from "@/lib/validation/import-schema";

/** Isolated synthetic content only; fixture refuses everyday endpoints. */
export async function openIndependentFixture(data: QuizImportV1 = subtopicQuiz(true, 120)) {
  const fixture = await openAdminAuthFixture();
  const quizId = randomUUID(), editionId = randomUUID(), revisionId = randomUUID();
  data = structuredClone(data);
  data.quiz.slug = `independent-size-${randomUUID()}`;
  async function close() {
    try {
      await fixture.db.query("begin");
      await fixture.db.query("set local session_replication_role='replica'");
      await fixture.db.query("delete from attempt_answers where attempt_id in(select id from attempts where edition_id=$1)", [editionId]);
      await fixture.db.query("delete from attempts where edition_id=$1", [editionId]);
      for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select id from edition_revisions where edition_id=$1)`, [editionId]);
      await fixture.db.query("delete from edition_revisions where edition_id=$1", [editionId]);
      await fixture.db.query("delete from quiz_editions where id=$1", [editionId]);
      await fixture.db.query("delete from quizzes where id=$1", [quizId]);
      await fixture.db.query("commit");
    } finally { await fixture.close(); }
  }
  try {
    await fixture.db.query("begin");
    await fixture.db.query("insert into quizzes(id,slug,title,primary_category) values($1,$2,$3,$4)", [quizId, data.quiz.slug, data.quiz.title, primaryCategory(data.questions[0].metadata)]);
    await fixture.db.query("insert into quiz_editions(id,quiz_id,number) values($1,$2,1)", [editionId, quizId]);
    await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,$3,$4,$5)", [revisionId, editionId, data.edition.title, data.edition.settings, JSON.stringify(data.filters)]);
    for (const [position, q] of data.questions.entries()) {
      await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values($1,$2,$3,$4,$5,$6,$7)", [revisionId, q.id, position, q.type, q.prompt, q.metadata, q.type === "multiple-choice" ? JSON.stringify(q.options) : null]);
      await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation) values($1,$2,$3,$4,$5,$6)", [revisionId, q.id, q.type, q.type === "multiple-choice" ? q.correctOptionId : null, q.type === "text-input" ? q.acceptedAnswers : null, q.explanation]);
    }
    await fixture.db.query("update edition_revisions set status='published',published_at=now() where id=$1", [revisionId]);
    await fixture.db.query("update quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revisionId, editionId]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); await close(); throw error; }
  return { ...fixture, data, quizId, editionId, revisionId, close };
}
