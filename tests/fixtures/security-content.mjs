import { randomUUID } from "node:crypto";

/** Shared only by guarded disposable build/runtime fixtures. */
export async function insertSecurityContent(db) {
  if (db.connectionParameters.host !== "127.0.0.1" || Number(db.connectionParameters.port) !== 55422 || db.connectionParameters.database !== "postgres") throw new Error("Disposable security fixture database required.");
  const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID(), draft = randomUUID();
  const slug = `security-${quiz}`;
  const markers = {
    accepted: `IIP_PRIVATE_ACCEPTED_${randomUUID()}`,
    explanation: `IIP_PRIVATE_EXPLANATION_${randomUUID()}`,
    unpublished: `IIP_UNPUBLISHED_${randomUUID()}`,
    admin: `IIP_ADMIN_METADATA_${randomUUID()}`,
    // An option identifier is public. Only its association with correctness is private.
    option: `IIP_OPTION_${randomUUID()}`,
  };
  await db.query("insert into public.quizzes(id,slug,title,primary_category) values ($1,$2,'Verifica di sicurezza','grammar:articoli')", [quiz, slug]);
  await db.query("insert into public.quiz_editions(id,quiz_id,number) values ($1,$2,1)", [edition, quiz]);
  for (const [i, id] of [revision, draft].entries()) {
    await db.query("insert into public.edition_revisions(id,edition_id,number,title,settings,import_origin) values ($1,$2,$3,'Verifica di sicurezza',$4,$5)",
      [id, edition, i + 1, { shuffleQuestions: true, shuffleOptions: true, correctionMode: "after-submit" }, markers.admin]);
    await db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values
      ($1,'typed',0,'text-input',$2,'{"category":"articoli"}',null),
      ($1,'choice',1,'multiple-choice','Scegli un articolo.','{"category":"articoli"}',$3)`,
      [id, i ? markers.unpublished : "Scrivi un articolo.", JSON.stringify([{ id: markers.option, text: "lo" }, { id: "other", text: "gli" }])]);
    await db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,correct_option_id,explanation) values
      ($1,'typed','text-input',$2,null,$3),($1,'choice','multiple-choice',null,$4,$3)`, [id, [markers.accepted], markers.explanation, markers.option]);
  }
  await db.query("update public.edition_revisions set status='published',published_at=now() where id=$1", [revision]);
  await db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
  // The option ID alone is public; only its association with correctness is
  // protected. Scan both database and application spellings, including escapes.
  const correctnessMarkers = ["correctOptionId", "correct_option_id"].map(key => JSON.stringify({ [key]: markers.option }).slice(1, -1));
  return { quiz, edition, revision, draft, slug, markers, privateMarkers: [markers.accepted, markers.explanation, markers.unpublished, markers.admin, ...correctnessMarkers] };
}
