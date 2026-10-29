-- One PostgREST call is one transaction. Invoker retains the caller's existing
-- table grants/RLS; no privileged client, policy or table changes are required.
create function public.import_quiz_draft(document jsonb, import_action text, origin text, fingerprint text)
-- PostgREST hoists this bounded, import-only timeout before executing the RPC.
-- The standard authenticated timeout is too short for 5,000 RLS-checked rows.
returns uuid language plpgsql security invoker set search_path = '' set statement_timeout = '60s' as $$
declare
  family public.quizzes;
  edition public.quiz_editions;
  revision uuid;
  next_number integer;
begin
  if not private.is_admin() then
    raise exception 'Operazione non autorizzata.' using errcode = '42501';
  end if;
  if import_action not in ('new-edition', 'draft-revision') or import_action is null
     or origin not in ('paste', 'file') or origin is null
     or fingerprint is null or fingerprint !~ '^[a-f0-9]{64}$'
     or document->>'schemaVersion' is distinct from '1'
     or jsonb_typeof(document->'questions') is distinct from 'array'
     or jsonb_array_length(document->'questions') not between 1 and 5000 then
    raise exception 'Importazione non valida.' using errcode = '22023';
  end if;
  -- Serialize same-family creation/collisions without a placeholder or upsert.
  perform pg_advisory_xact_lock(hashtextextended(document->'quiz'->>'slug', 0));
  select * into family from public.quizzes where slug = document->'quiz'->>'slug' for update;
  if not found then
    if import_action <> 'new-edition' then
      raise exception 'Versione inesistente.' using errcode = 'P0002';
    end if;
    insert into public.quizzes(slug,title,description,level)
      values(document->'quiz'->>'slug',document->'quiz'->>'title',document->'quiz'->>'description',document->'quiz'->>'level')
      returning * into family;
  elsif family.title is distinct from document->'quiz'->>'title'
     or family.description is distinct from document->'quiz'->>'description'
     or family.level is distinct from document->'quiz'->>'level' then
    raise exception 'Metadati del test diversi.' using errcode = 'P0003';
  end if;
  select * into edition from public.quiz_editions
    where quiz_id=family.id and number=(document->'edition'->>'number')::integer for update;
  if import_action = 'new-edition' then
    if found then raise exception 'Versione già esistente.' using errcode = '23505'; end if;
    insert into public.quiz_editions(quiz_id,number)
      values(family.id,(document->'edition'->>'number')::integer) returning * into edition;
  elsif not found then
    raise exception 'Versione inesistente.' using errcode = 'P0002';
  end if;
  select coalesce(max(number),0)+1 into next_number from public.edition_revisions where edition_id=edition.id;
  insert into public.edition_revisions(edition_id,number,title,settings,filters,import_origin,import_fingerprint,edited_by)
    values(edition.id,next_number,document->'edition'->>'title',document->'edition'->'settings',document->'filters',origin,fingerprint,auth.uid())
    returning id into revision;
  insert into public.revision_questions(revision_id,question_id,position,type,prompt,metadata,options)
    select revision,q->>'id',(position-1)::integer,q->>'type',q->>'prompt',coalesce(q->'metadata','{}'::jsonb),q->'options'
    from jsonb_array_elements(document->'questions') with ordinality as items(q,position);
  insert into public.revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation)
    select revision,q->>'id',q->>'type',q->>'correctOptionId',
      case when q->>'type'='text-input' then array(select jsonb_array_elements_text(q->'acceptedAnswers')) end,
      q->>'explanation' from jsonb_array_elements(document->'questions') as items(q);
  return revision;
end;
$$;
revoke all on function public.import_quiz_draft(jsonb,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.import_quiz_draft(jsonb,text,text,text) to authenticated;
