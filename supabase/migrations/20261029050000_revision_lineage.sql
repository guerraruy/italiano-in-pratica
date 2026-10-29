-- Keep correction provenance valid even under trusted direct admin writes.
-- Strictly decreasing published-source numbers make cycles impossible without
-- a recursive history subsystem. Existing published-snapshot guards still apply.
create function private.guard_correction_lineage() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if TG_OP='UPDATE' and NEW.source_revision_id is distinct from OLD.source_revision_id then
    raise exception 'La revisione di origine non può cambiare.' using errcode='23514';
  end if;
  if NEW.source_revision_id is not null and not exists (
    select 1 from public.edition_revisions r where r.id=NEW.source_revision_id
      and r.edition_id=NEW.edition_id and r.status='published' and r.number<NEW.number
  ) then
    raise exception 'L’origine deve essere una revisione pubblicata precedente della stessa versione.' using errcode='23514';
  end if;
  return NEW;
end;
$$;
revoke all on function private.guard_correction_lineage() from public,anon,authenticated,service_role;
create trigger valid_correction_lineage before insert or update on public.edition_revisions
  for each row execute function private.guard_correction_lineage();
