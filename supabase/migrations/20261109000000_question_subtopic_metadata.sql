-- Optional JSON v1 metadata extension; no row rewrites, grants or RLS changes.
-- Keep the original five keys' semantics. Subtopics use the existing lowercase
-- hyphenated slug convention, bounded to 120 ASCII characters.
-- One ALTER is atomic: validation failure leaves the original constraint intact.
alter table public.revision_questions
  drop constraint revision_questions_metadata_check,
  add constraint revision_questions_metadata_check check (
    jsonb_typeof(metadata) = 'object' and
    metadata - array['category', 'verb', 'tense', 'person', 'pronounVariant', 'subtopic'] = '{}' and
    (
      not (metadata ? 'subtopic') or
      (
        jsonb_typeof(metadata->'subtopic') = 'string' and
        char_length(metadata->>'subtopic') between 1 and 120 and
        (metadata->>'subtopic') collate "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      )
    )
  );
