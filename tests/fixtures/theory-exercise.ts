import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";

/** One synthetic association target, owned only by the isolated theory suite. */
export async function openTheoryExercise() {
  const fixture = await openAdminAuthFixture();
  const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
  try {
    await fixture.db.query("begin");
    await fixture.db.query("insert into quizzes(id,slug,title,primary_category) values($1,'congiuntivo-che-o-di-infinito','Congiuntivo sintetico','grammar:teoria-test')", [quiz]);
    await fixture.db.query("insert into quiz_editions(id,quiz_id,number) values($1,$2,1)", [edition, quiz]);
    await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,'Esercizio sintetico',$3,'[]')", [revision, edition, { shuffleQuestions: true, shuffleOptions: false, correctionMode: "after-submit" }]);
    await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata) values($1,'theory-test',0,'text-input','Esempio sintetico pubblico.',$2)", [revision, { category: "teoria-test" }]);
    await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation) values($1,'theory-test','text-input',$2,'THEORY_PRIVATE_EXPLANATION')", [revision, ["THEORY_PRIVATE_ANSWER"]]);
    await fixture.db.query("update edition_revisions set status='published',published_at=now() where id=$1", [revision]);
    await fixture.db.query("update quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); await fixture.close(); throw error; }
  return { ...fixture, edition, async close() {
    try {
      await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
      for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id=$1`, [revision]);
      await fixture.db.query("delete from edition_revisions where id=$1", [revision]);
      await fixture.db.query("delete from quiz_editions where id=$1", [edition]);
      await fixture.db.query("delete from quizzes where id=$1", [quiz]); await fixture.db.query("commit");
    } finally { await fixture.close(); }
  } };
}
