-- Extend the existing category guard only. No row rewrites, grants or RLS changes.
create or replace function private.question_primary_category(metadata jsonb) returns text
language sql immutable set search_path='' as $$
  select case
    when metadata ?| array['verb','tense','person'] then
      case when jsonb_typeof(metadata->'verb')='string' and length(btrim(metadata->>'verb'))>0
        and jsonb_typeof(metadata->'tense')='string' and length(btrim(metadata->>'tense'))>0
        and (
          (metadata->>'tense' in ('gerundio','participio passato') and not (metadata ? 'person'))
          or (metadata->>'tense' not in ('gerundio','participio passato')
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
