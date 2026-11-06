import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
import { insertSecurityContent } from "./security-content.mjs";

/** Only disposable 55421/55422 data; distinct sources make leaks attributable. */
export async function openSecurityFixture() {
  const f = await openAdminAuthFixture();
  const content = await insertSecurityContent(f.db);
  const { quiz, edition, revision } = content;
  return { ...f, ...content,
    async saved(userId: string, answer = `Risposta privata ${randomUUID()}`) {
      const id = randomUUID();
      await f.db.query("insert into public.attempts(id,user_id,edition_id,revision_id,item_count,correct_count) values ($1,$2,$3,$4,1,0)", [id, userId, edition, revision]);
      await f.db.query("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values ($1,$2,'typed',0,$3,false)", [id, revision, answer]);
      return id;
    },
    async close() {
      try {
        // Owner teardown is scoped to this randomly named family, including copies/corrections.
        await f.db.query("begin");
        await f.db.query("set local session_replication_role='replica'");
        await f.db.query("delete from public.attempt_answers where attempt_id in (select a.id from public.attempts a join public.quiz_editions e on e.id=a.edition_id where e.quiz_id=$1)", [quiz]);
        await f.db.query("delete from public.attempts where edition_id in (select id from public.quiz_editions where quiz_id=$1)", [quiz]);
        for (const table of ["revision_answer_keys", "revision_questions"]) await f.db.query(`delete from public.${table} where revision_id in (select r.id from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where e.quiz_id=$1)`, [quiz]);
        await f.db.query("delete from public.edition_lifecycle_metadata where edition_id in (select id from public.quiz_editions where quiz_id=$1)", [quiz]);
        await f.db.query("delete from public.edition_revisions where edition_id in (select id from public.quiz_editions where quiz_id=$1)", [quiz]);
        await f.db.query("delete from public.quiz_editions where quiz_id=$1", [quiz]);
        await f.db.query("delete from public.quizzes where id=$1", [quiz]);
        await f.db.query("commit");
      } finally { await f.close(); }
    },
  };
}
