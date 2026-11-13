-- Forward-only contract extension. Prepare/review separately from activation.
-- No row rewrites, data DML, role, RLS or grant changes.
alter table public.revision_questions
  drop constraint revision_questions_metadata_check,
  add constraint revision_questions_metadata_check check (
    jsonb_typeof(metadata) = 'object' and
    metadata - array['category','verb','tense','person','pronounVariant','subtopic','polarity'] = '{}' and
    (not (metadata ? 'subtopic') or (
      jsonb_typeof(metadata->'subtopic') = 'string' and
      char_length(metadata->>'subtopic') between 1 and 120 and
      (metadata->>'subtopic') collate "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    )) and
    (not (metadata ? 'polarity') or (
      jsonb_typeof(metadata->'polarity') = 'string' and
      metadata->>'polarity' in ('affirmative','negative') and
      metadata->>'tense' = 'imperativo'
    ))
  );

create or replace function private.question_primary_category(metadata jsonb) returns text
language sql immutable set search_path='' as $$
  select case
    when metadata ?| array['verb','tense','person','polarity'] then
      case when jsonb_typeof(metadata->'verb')='string' and length(btrim(metadata->>'verb'))>0
        and jsonb_typeof(metadata->'tense')='string' and length(btrim(metadata->>'tense'))>0
        and (
          (metadata->>'tense' in ('gerundio','participio passato') and not (metadata ?| array['person','polarity']))
          or (metadata->>'tense' = 'imperativo'
            and lower(metadata->>'verb') not in ('potere','dovere','bastare','appartenere')
            and metadata->>'person' in ('tu','Lei','noi','voi')
            and metadata->>'polarity' in ('affirmative','negative'))
          or (metadata->>'tense' not in ('gerundio','participio passato','imperativo')
            and not (metadata ? 'polarity')
            and metadata->>'person' in ('io','tu','lui/lei','noi','voi','loro'))
        )
        and not (metadata ? 'pronounVariant')
        and coalesce(metadata->>'category','') not in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed','reflexive-unstressed','reflexive-stressed','ne','reflexive-ne')
      then 'conjugation' end
    when metadata->>'category' in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') then
      case when metadata->>'pronounVariant' in ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine') then 'pronouns' end
    when metadata->>'category' = 'ne' then
      case when not (metadata ? 'pronounVariant') then 'pronouns' end
    when metadata->>'category' in ('reflexive-unstressed','reflexive-stressed','reflexive-ne') then
      case when not (metadata ? 'pronounVariant') or metadata->>'pronounVariant' in
        ('io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine','loro') then 'pronouns' end
    when jsonb_typeof(metadata->'category')='string' and length(btrim(metadata->>'category'))>0
      and not (metadata ? 'pronounVariant') then 'grammar:'||(metadata->>'category')
  end;
$$;
