-- Synthetic predecessor data, loaded before the legacy parity backfill.
do $$
declare family uuid:=gen_random_uuid(); eid uuid:=gen_random_uuid(); rid uuid; live uuid;
begin
 insert into public.quizzes(id,slug,title,primary_category) values(family,'preposizioni-sintetiche','Preposizioni','grammar:preposizioni');
 insert into public.quiz_editions(id,quiz_id,number,display_name) values(eid,family,1,'Uso e costruzioni');
 for n in 3..4 loop
  insert into public.edition_revisions(edition_id,number,title,settings,filters,source_revision_id)
  values(eid,n,'Uso e costruzioni','{"shuffleQuestions":true,"shuffleOptions":true,"correctionMode":"after-submit"}',
   jsonb_build_array(jsonb_build_object('key','subtopic','label','Argomento','values',
    (select jsonb_agg('tema-'||i order by i) from generate_series(1,22) i))),live) returning id into rid;
  insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata)
  select rid,'esempio-'||i,i-1,'text-input','Completa: vado ___ Roma. (Esercizio '||i||')',
    jsonb_build_object('category','preposizioni','subtopic','tema-'||(1+(i-1)%22)) from generate_series(1,1770) i;
  insert into public.revision_answer_keys(revision_id,question_id,type,accepted_answers)
  select rid,question_id,type,array['a'] from public.revision_questions where revision_id=rid;
  if n=3 then
   live:=rid;
   update public.edition_revisions set status='published',published_at=now() where id=rid;
   update public.quiz_editions set visibility='published',active_revision_id=rid where id=eid;
  end if;
 end loop;
end $$;
