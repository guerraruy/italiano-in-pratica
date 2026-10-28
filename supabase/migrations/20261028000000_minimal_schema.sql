-- Storage foundation only. No application access grants or authorization policies.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or length(btrim(display_name)) > 0),
  role text not null default 'student' check (role in ('student', 'admin')),
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(btrim(title)) > 0),
  description text,
  level text,
  catalog_metadata jsonb not null default '{}' check (jsonb_typeof(catalog_metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.quiz_editions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id),
  number integer not null check (number > 0),
  visibility text not null default 'unpublished' check (visibility in ('unpublished', 'published', 'archived')),
  active_revision_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (quiz_id, number),
  check (visibility <> 'published' or active_revision_id is not null)
);

create table public.edition_revisions (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.quiz_editions(id),
  number integer not null check (number > 0),
  schema_version integer not null default 1 check (schema_version = 1),
  title text not null check (length(btrim(title)) > 0),
  status text not null default 'draft' check (status in ('draft', 'published')),
  settings jsonb not null check (
    jsonb_typeof(settings) = 'object' and
    settings ?& array['shuffleQuestions', 'shuffleOptions', 'correctionMode'] and
    jsonb_typeof(settings->'shuffleQuestions') = 'boolean' and
    jsonb_typeof(settings->'shuffleOptions') = 'boolean' and
    settings->>'correctionMode' = 'after-submit' and
    settings - array['shuffleQuestions', 'shuffleOptions', 'correctionMode'] = '{}'
  ),
  filters jsonb not null default '[]' check (jsonb_typeof(filters) = 'array'),
  import_origin text,
  import_fingerprint text check (import_fingerprint ~ '^[a-f0-9]{64}$'),
  edited_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  unique (edition_id, number),
  unique (edition_id, id),
  check ((status = 'published') = (published_at is not null)),
  check (status <> 'published' or settings->>'shuffleQuestions' = 'true')
);

alter table public.quiz_editions add constraint active_revision_edition_fk
  foreign key (id, active_revision_id) references public.edition_revisions(edition_id, id);

create table public.revision_questions (
  revision_id uuid not null references public.edition_revisions(id) on delete cascade,
  question_id text not null check (question_id ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'),
  position integer not null check (position >= 0),
  type text not null check (type in ('multiple-choice', 'text-input')),
  prompt text not null check (length(btrim(prompt)) > 0),
  metadata jsonb not null default '{}' check (
    jsonb_typeof(metadata) = 'object' and
    metadata - array['category', 'verb', 'tense', 'person', 'pronounVariant'] = '{}'
  ),
  options jsonb,
  primary key (revision_id, question_id),
  unique (revision_id, position),
  unique (revision_id, question_id, type),
  check ((type = 'text-input' and options is null) or
    (type = 'multiple-choice' and options is not null and jsonb_typeof(options) = 'array' and jsonb_array_length(options) >= 2))
);

create table public.revision_answer_keys (
  revision_id uuid not null,
  question_id text not null,
  type text not null,
  correct_option_id text,
  accepted_answers text[],
  explanation text,
  primary key (revision_id, question_id),
  foreign key (revision_id, question_id, type)
    references public.revision_questions(revision_id, question_id, type) on delete cascade,
  check (
    (type = 'multiple-choice' and correct_option_id is not null and accepted_answers is null) or
    (type = 'text-input' and correct_option_id is null and cardinality(accepted_answers) > 0 and accepted_answers is not null and array_position(accepted_answers, null) is null)
  )
);

-- Only completed saved learner attempts; guest attempt envelopes belong to Task 2.3.
create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  edition_id uuid not null,
  revision_id uuid not null,
  filters jsonb not null default '{}' check (jsonb_typeof(filters) = 'object'),
  started_at timestamptz not null default now(),
  submitted_at timestamptz not null default now(),
  item_count integer not null check (item_count > 0),
  correct_count integer not null check (correct_count >= 0 and correct_count <= item_count),
  foreign key (edition_id, revision_id) references public.edition_revisions(edition_id, id),
  unique (id, revision_id),
  check (submitted_at >= started_at)
);
create index attempts_user_submitted_idx on public.attempts(user_id, submitted_at desc);
create index attempts_revision_idx on public.attempts(edition_id, revision_id);

create table public.attempt_answers (
  attempt_id uuid not null,
  revision_id uuid not null,
  question_id text not null,
  position integer not null check (position >= 0),
  response text not null,
  is_correct boolean not null,
  option_order jsonb check (option_order is null or jsonb_typeof(option_order) = 'array'),
  primary key (attempt_id, question_id),
  unique (attempt_id, position),
  foreign key (attempt_id, revision_id) references public.attempts(id, revision_id) on delete cascade,
  foreign key (revision_id, question_id) references public.revision_questions(revision_id, question_id)
);
create index attempt_answers_question_idx on public.attempt_answers(revision_id, question_id);

create table public.account_approval_events (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  previous_status text not null check (previous_status in ('pending', 'approved', 'rejected', 'suspended')),
  new_status text not null check (new_status in ('pending', 'approved', 'rejected', 'suspended')),
  created_at timestamptz not null default now(),
  check (previous_status <> new_status)
);
create index approval_events_applicant_idx on public.account_approval_events(applicant_id, created_at);
create index approval_events_actor_idx on public.account_approval_events(actor_id);
create index revisions_editor_idx on public.edition_revisions(edited_by);

-- Child edits lock the parent, serializing edits against publication. Both old
-- and new parents must be checked when moving a row between draft revisions.
create function public.guard_revision_content() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid;
begin
  for target in
    select distinct id from unnest(array[
      case when TG_OP <> 'INSERT' then OLD.revision_id end,
      case when TG_OP <> 'DELETE' then NEW.revision_id end
    ]) as ids(id) where id is not null order by id
  loop
    perform 1 from public.edition_revisions where id = target and status = 'published' for update;
    if found then raise exception 'Published revision content is immutable' using errcode = '23514'; end if;
    perform 1 from public.edition_revisions where id = target for update;
    -- Check again after waiting for a concurrent publisher's row lock.
    if exists (select 1 from public.edition_revisions where id = target and status = 'published') then
      raise exception 'Published revision content is immutable' using errcode = '23514';
    end if;
  end loop;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create trigger immutable_questions before insert or update or delete on public.revision_questions
  for each row execute function public.guard_revision_content();
create trigger immutable_keys before insert or update or delete on public.revision_answer_keys
  for each row execute function public.guard_revision_content();

create function public.guard_revision_snapshot() returns trigger
language plpgsql set search_path = '' as $$
begin
  if TG_OP <> 'INSERT' and OLD.status = 'published' then
    raise exception 'Published revision snapshot is immutable' using errcode = '23514';
  end if;
  if TG_OP = 'INSERT' and NEW.status = 'published' then
    raise exception 'Create a draft before publishing' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and NEW.status = 'published' then
    if not exists (select 1 from public.revision_questions where revision_id = NEW.id) or exists (
      select 1 from public.revision_questions q left join public.revision_answer_keys k
        on k.revision_id = q.revision_id and k.question_id = q.question_id
      where q.revision_id = NEW.id and (k.question_id is null or
        (q.type = 'multiple-choice' and not exists (
          select 1 from jsonb_array_elements(q.options) o where o->>'id' = k.correct_option_id
        )))
    ) then
      raise exception 'Publication requires questions and matching answer keys' using errcode = '23514';
    end if;
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create trigger immutable_revision before insert or update or delete on public.edition_revisions
  for each row execute function public.guard_revision_snapshot();

create function public.guard_published_reference() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid;
begin
  if TG_TABLE_NAME = 'quiz_editions' then target := NEW.active_revision_id;
  else target := NEW.revision_id;
  end if;
  if target is not null and not exists (
    select 1 from public.edition_revisions where id = target and status = 'published'
  ) then
    raise exception 'Reference must identify a published revision' using errcode = '23514';
  end if;
  return NEW;
end;
$$;
create trigger active_published_revision before insert or update on public.quiz_editions
  for each row execute function public.guard_published_reference();
create trigger attempt_published_revision before insert or update on public.attempts
  for each row execute function public.guard_published_reference();

-- Supabase public-schema defaults otherwise expose new tables through PostgREST.
-- Withhold ALL application-role access now. Task 1.5 owns restrictive RLS policies
-- and deliberate grants; there are no policies, views or SECURITY DEFINER RPCs here.
revoke all on table public.profiles, public.quizzes, public.quiz_editions,
  public.edition_revisions, public.revision_questions, public.revision_answer_keys,
  public.attempts, public.attempt_answers, public.account_approval_events
  from anon, authenticated, service_role;
revoke all on function public.guard_revision_content(), public.guard_revision_snapshot(),
  public.guard_published_reference() from public, anon, authenticated, service_role;
