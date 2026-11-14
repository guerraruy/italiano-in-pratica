-- Additive presentation settings only. Never changes content or category ownership.
create table public.category_display_settings (
  category_id text primary key check (length(category_id) > 0),
  title text not null check (title=btrim(title) and length(title) between 1 and 200),
  description text not null check (description=btrim(description) and length(description)<=1000),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.category_display_settings enable row level security;
revoke all on public.category_display_settings from public,anon,authenticated,service_role;
grant select on public.category_display_settings to anon,authenticated;
grant insert(category_id,title,description), update(title,description,updated_at) on public.category_display_settings to authenticated;
create policy published_category_display on public.category_display_settings for select to anon,authenticated using (
  exists (select 1 from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id
    join public.published_revisions r on r.id=e.active_revision_id and r.edition_id=e.id
    where q.primary_category=category_id and e.visibility='published'
      and exists(select 1 from public.revision_questions rq where rq.revision_id=r.id))
);
create policy admin_category_display_read on public.category_display_settings for select to authenticated using ((select private.is_admin()));
create policy admin_category_display_insert on public.category_display_settings for insert to authenticated with check ((select private.is_admin()));
create policy admin_category_display_update on public.category_display_settings for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create function public.save_category_display(target_category text, public_title text, public_description text, expected_version timestamptz)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare current_version timestamptz; next_version timestamptz;
begin
  if not private.is_admin() then raise exception 'Operazione non autorizzata.' using errcode='42501'; end if;
  if public_title is null or public_title<>btrim(public_title) or length(public_title) not between 1 and 200
    or public_description is null or public_description<>btrim(public_description) or length(public_description)>1000
    or not exists(select 1 from public.quizzes where primary_category=target_category) then
    raise exception 'Titolo, descrizione o categoria non validi.' using errcode='22023';
  end if;
  -- Serialize both first saves and updates, including races on a missing row.
  perform pg_advisory_xact_lock(hashtextextended('category-display:'||target_category,0));
  select updated_at into current_version from public.category_display_settings where category_id=target_category for update;
  if current_version is distinct from expected_version then
    raise exception 'La categoria è cambiata. Ricarica la pagina.' using errcode='P0002';
  end if;
  if current_version is null then
    insert into public.category_display_settings(category_id,title,description) values(target_category,public_title,public_description) returning updated_at into next_version;
  else
    update public.category_display_settings set title=public_title,description=public_description,
      updated_at=greatest(clock_timestamp(),current_version+interval '1 microsecond')
      where category_id=target_category returning updated_at into next_version;
  end if;
  return next_version;
end;
$$;
revoke all on function public.save_category_display(text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.save_category_display(text,text,text,timestamptz) to authenticated;

-- Owner-approved initial public copy. These are settings, not educational rows.
insert into public.category_display_settings(category_id,title,description) values
('grammar:congiuntivo-che-di-infinito','Congiuntivo e infinito','Impara quando usare il congiuntivo e le costruzioni con "che" e "di + infinito".'),
('conjugation','Coniugazioni verbali','Allenati con i tempi e le forme verbali dell''italiano.'),
('grammar:preposizioni','Preposizioni italiane','Esercitati con le preposizioni semplici e articolate e le costruzioni più comuni.'),
('pronouns','Pronomi diretti e indiretti','Impara a riconoscere e utilizzare i pronomi personali atoni e tonici.');
