-- Keep the already applied display-name migration intact. btrim(text) removes
-- spaces only; reject other whitespace-only names even in direct admin RPCs.
-- Nullable existing names remain valid. No stored content is rewritten.
alter table public.quiz_editions add constraint quiz_editions_display_name_nonblank
  check (display_name is null or display_name ~ '[^[:space:]]');
