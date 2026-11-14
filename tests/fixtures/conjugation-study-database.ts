import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
import { studyQuestions, studyTenses, studyVerbs } from "./conjugation-study";

/** The test environment guard permits only the disposable 55421/55422 stack.
 * Bind the same stable group ID used in production to synthetic content. */
export async function openStudyFixture() {
  const fixture = await openAdminAuthFixture();
  const edition = "30000000-0000-4000-8000-000000000001";
  const original = (await fixture.db.query("select e.active_revision_id,e.quiz_id,q.primary_category from quiz_editions e join quizzes q on q.id=e.quiz_id where e.id=$1", [edition])).rows[0];
  const revision = randomUUID(), draft = randomUUID(), superseded = randomUUID();
  const { questions, keys } = studyQuestions(studyVerbs);
  // A duplicate slot with an additional explicitly accepted alternative.
  questions.push({ ...questions[0], question_id: "study-repeated-slot" }); keys.set("study-repeated-slot", ["vado", "forma alternativa pubblicata"]);
  const filters = [{ key: "verb", label: "Verbo", values: studyVerbs }, { key: "tense", label: "Tempo verbale", values: studyTenses }];
  async function close() {
    try {
      await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
      await fixture.db.query("update quiz_editions set active_revision_id=$1,visibility='published' where id=$2", [original.active_revision_id, edition]);
      await fixture.db.query("update quizzes set primary_category=$1 where id=$2", [original.primary_category, original.quiz_id]);
      for (const table of ["revision_answer_keys", "revision_questions", "edition_revisions"]) await fixture.db.query(`delete from ${table} where ${table === "edition_revisions" ? "id" : "revision_id"}=any($1::uuid[])`, [[revision, draft, superseded]]);
      await fixture.db.query("commit");
    } finally { await fixture.close(); }
  }
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    await fixture.db.query("update quizzes set primary_category='conjugation' where id=$1", [original.quiz_id]);
    for (const [id, number, status] of [[superseded, 501, "published"], [revision, 502, "published"], [draft, 503, "draft"]]) {
      await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,status,schema_version,settings,filters,published_at) values($1,$2,$3,'Studio sintetico',$4,1,$5,$6,case when $4='published' then now() else null end)", [id, edition, number, status, { shuffleQuestions: true, shuffleOptions: false, correctionMode: "after-submit" }, JSON.stringify(filters)]);
      // Keep sentinel revisions small; they must never be read by public study.
      const payload = (id === revision ? questions : questions.slice(0, 6)).map((question, position) => ({
        question_id: question.question_id, position, metadata: question.metadata,
        accepted_answers: id === revision ? keys.get(question.question_id) : [id === draft ? "STUDY_DRAFT_SECRET" : "STUDY_SUPERSEDED_SECRET"],
      }));
      await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata) select $1,x.question_id,x.position,'text-input','STUDY_PRIVATE_PROMPT',x.metadata from jsonb_to_recordset($2::jsonb) x(question_id text,position int,metadata jsonb)", [id, JSON.stringify(payload)]);
      await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,accepted_answers,explanation) select $1,x.question_id,'text-input',x.accepted_answers,'STUDY_PRIVATE_EXPLANATION' from jsonb_to_recordset($2::jsonb) x(question_id text,accepted_answers text[])", [id, JSON.stringify(payload)]);
    }
    await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2", [revision, edition]);
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); await close(); throw error; }
  return { ...fixture, edition, revision, draft, superseded, questions, keys, close };
}
