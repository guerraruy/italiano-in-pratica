-- Development domain correction. Replay on a fresh LOCAL database with db:reset.
-- No backfill/rewrite of immutable snapshots or attempt history is attempted.
alter table public.quizzes add column primary_category text not null
  check (primary_category in ('conjugation','pronouns') or
    (primary_category like 'grammar:%' and length(primary_category)>8 and
     substring(primary_category from 9)=btrim(substring(primary_category from 9))));
create index quizzes_primary_category_idx on public.quizzes(primary_category);

create function private.question_primary_category(metadata jsonb) returns text
language sql immutable set search_path='' as $$
  select case
    when metadata ?| array['verb','tense','person'] then
      case when jsonb_typeof(metadata->'verb')='string' and length(btrim(metadata->>'verb'))>0
        and jsonb_typeof(metadata->'tense')='string' and length(btrim(metadata->>'tense'))>0
        and metadata->>'person' in ('io','tu','lui/lei','noi','voi','loro')
        and not (metadata ? 'pronounVariant')
        and coalesce(metadata->>'category','') not in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed')
      then 'conjugation' end
    when metadata->>'category' in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') then
      case when metadata->>'pronounVariant' in ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine') then 'pronouns' end
    when jsonb_typeof(metadata->'category')='string' and length(btrim(metadata->>'category'))>0
      and not (metadata ? 'pronounVariant') then 'grammar:'||(metadata->>'category')
  end;
$$;
revoke all on function private.question_primary_category(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.question_primary_category(jsonb) to authenticated;

create function private.guard_primary_category() returns trigger
language plpgsql set search_path='' as $$
declare expected text;
begin
  if TG_TABLE_NAME='quizzes' then
    if NEW.primary_category is distinct from OLD.primary_category then
      raise exception 'La categoria del test non può cambiare.' using errcode='23514';
    end if;
  elsif TG_TABLE_NAME='quiz_editions' then
    if NEW.quiz_id is distinct from OLD.quiz_id then
      raise exception 'La versione non può cambiare test o categoria.' using errcode='23514';
    end if;
  elsif TG_TABLE_NAME='edition_revisions' then
    if NEW.edition_id is distinct from OLD.edition_id then
      raise exception 'La revisione non può cambiare versione.' using errcode='23514';
    end if;
  else
    select q.primary_category into expected from public.edition_revisions r
      join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
      where r.id=NEW.revision_id;
    if expected is not null and private.question_primary_category(NEW.metadata) is distinct from expected then
      raise exception 'Le domande devono appartenere alla categoria della versione.' using errcode='23514';
    end if;
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_primary_category() from public,anon,authenticated,service_role;
create trigger fixed_quiz_category before update on public.quizzes for each row execute function private.guard_primary_category();
create trigger fixed_edition_category before update on public.quiz_editions for each row execute function private.guard_primary_category();
create trigger fixed_revision_category before update on public.edition_revisions for each row execute function private.guard_primary_category();
create trigger matching_question_category before insert or update on public.revision_questions for each row execute function private.guard_primary_category();
-- One PostgREST call is one transaction. Invoker retains the caller's existing
-- table grants/RLS; no privileged client, policy or table changes are required.
create or replace function public.import_quiz_draft(document jsonb, import_action text, origin text, fingerprint text)
-- PostgREST hoists this bounded, import-only timeout before executing the RPC.
-- The standard authenticated timeout is too short for 5,000 RLS-checked rows.
returns uuid language plpgsql security invoker set search_path = '' set statement_timeout = '60s' as $$
declare
  family public.quizzes;
  edition public.quiz_editions;
  revision uuid;
  next_number integer;
  primary_subject text;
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
  select min(private.question_primary_category(coalesce(q->'metadata','{}'::jsonb))) into primary_subject
    from jsonb_array_elements(document->'questions') as items(q);
  if primary_subject is null or exists (
    select 1 from jsonb_array_elements(document->'questions') as items(q)
    where private.question_primary_category(coalesce(q->'metadata','{}'::jsonb)) is distinct from primary_subject
  ) then raise exception 'Una versione deve contenere un solo argomento identificabile.' using errcode='23514'; end if;
  -- Serialize same-family creation/collisions without a placeholder or upsert.
  perform pg_advisory_xact_lock(hashtextextended(document->'quiz'->>'slug', 0));
  select * into family from public.quizzes where slug = document->'quiz'->>'slug' for update;
  if not found then
    if import_action <> 'new-edition' then
      raise exception 'Versione inesistente.' using errcode = 'P0002';
    end if;
    insert into public.quizzes(slug,title,description,level,primary_category)
      values(document->'quiz'->>'slug',document->'quiz'->>'title',document->'quiz'->>'description',document->'quiz'->>'level',primary_subject)
      returning * into family;
  elsif family.primary_category is distinct from primary_subject
     or family.title is distinct from document->'quiz'->>'title'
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
