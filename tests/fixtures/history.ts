import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";
export async function openHistoryFixture(originalTitle = "Articoli originali") {
  const f=await openAdminAuthFixture();
  const quiz=randomUUID(),edition=randomUUID(),revision=randomUUID(),newRevision=randomUUID();
  await f.db.query("insert into public.quizzes(id,slug,title,primary_category) values ($1,$2,'Famiglia di prova','grammar:articoli')",[quiz,`history-${quiz}`]);
  await f.db.query("insert into public.quiz_editions(id,quiz_id,number) values ($1,$2,1)",[edition,quiz]);
  for(const [i,id] of [revision,newRevision].entries()) {
    await f.db.query("insert into public.edition_revisions(id,edition_id,number,title,settings) values ($1,$2,$3,$4,$5)",[id,edition,i+1,i?"Titolo corretto":originalTitle,{shuffleQuestions:true,shuffleOptions:true,correctionMode:"after-submit"}]);
    await f.db.query(`insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values
      ($1,'typed',0,'text-input',$2,'{"category":"articoli"}',null),
      ($1,'choice',1,'multiple-choice',$3,'{"category":"articoli"}','[{"id":"a","text":"lo"},{"id":"b","text":"gli"}]')`,[id,i?"Frase corretta.":"Frase originale.",i?"Scelta corretta.":"Scelta originale."]);
    await f.db.query(`insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers,correct_option_id,explanation) values
      ($1,'typed','text-input',$2,null,$3),($1,'choice','multiple-choice',null,$4,$3)`,[id,[i?"nuova":"è"],i?"Spiegazione corretta.":"Spiegazione originale.",i?"b":"a"]);
    await f.db.query("update public.edition_revisions set status='published',published_at=now() where id=$1",[id]);
  }
  await f.db.query("update public.quiz_editions set visibility='published',active_revision_id=$1 where id=$2",[revision,edition]);
  return {...f,quiz,edition,revision,newRevision,
    async saved(userId:string,{time="2026-10-01T10:00:00.123456Z",correct=1,total=2,id=randomUUID()}={}) {
      await f.db.query("insert into public.attempts(id,user_id,edition_id,revision_id,started_at,submitted_at,item_count,correct_count) values ($1,$2,$3,$4,$5,$5,$6,$7)",[id,userId,edition,revision,time,total,correct]);
      // Choice first, unlike the revision order. Correctness is authoritative storage.
      await f.db.query("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct,option_order) values ($1,$2,'choice',0,'b',$3,'[\"b\",\"a\"]')",[id,revision,correct===2 || (total===1 && correct===1)]);
      if(total===2)await f.db.query("insert into public.attempt_answers(attempt_id,revision_id,question_id,position,response,is_correct) values ($1,$2,'typed',1,'  È  ',$3)",[id,revision,correct>0]);
      return id;
    },
    async close() {
      try {
        await f.db.query("delete from public.attempts where edition_id=$1",[edition]);
        await f.db.query("begin");await f.db.query("set local session_replication_role='replica'");
        for(const table of ["revision_answer_keys","revision_questions"])await f.db.query(`delete from public.${table} where revision_id=any($1::uuid[])`,[[revision,newRevision]]);
        await f.db.query("delete from public.edition_revisions where edition_id=$1",[edition]);await f.db.query("delete from public.quiz_editions where id=$1",[edition]);await f.db.query("delete from public.quizzes where id=$1",[quiz]);await f.db.query("commit");
      } finally {await f.close();}
    },
  };
}
