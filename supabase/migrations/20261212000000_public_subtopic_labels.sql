-- Extend only the published inventory projection. Preserve the existing signature and ACL.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.qs_inventory_page(
  target uuid, dimension text, prefix text default '', after_value text default null,
  page_size integer default 100, expected_revision uuid default null
) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare
  revision uuid;
  versions boolean;
  legacy_labels jsonb := '{}';
  values_json jsonb := '[]';
  labels_json jsonb := '[]';
  row record;
  bytes integer := 0;
  item_bytes integer;
  more boolean := false;
  last_value text;
begin
  if dimension not in ('verb','tense','person','polarity','category','pronounVariant','subtopic') or dimension is null
    or prefix is null or length(prefix)>120 or page_size is null or page_size not between 1 and 100 then
    raise exception 'Richiesta non valida.' using errcode='22023';
  end if;
  revision := private.qs_read_revision(target);
  if expected_revision is not null and revision<>expected_revision then
    raise exception 'Il gruppo è cambiato.' using errcode='40001';
  end if;
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;

  if dimension='subtopic' and not versions then
    -- Read only declared strings. A malformed legacy entry cannot duplicate an inventory row.
    select coalesce(jsonb_object_agg(item->>'value',item->>'label' order by filter_pos desc,label_pos desc),'{}')
    into legacy_labels
    from public.edition_revisions r
    cross join lateral jsonb_array_elements(r.filters) with ordinality as f(filter,filter_pos)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(filter->'labels')='array'
      then filter->'labels' else '[]'::jsonb end) with ordinality as l(item,label_pos)
    where r.id=revision and filter->>'key'='subtopic'
      and jsonb_typeof(item->'value')='string' and jsonb_typeof(item->'label')='string'
      and btrim(item->>'label')<>'';
  end if;

  for row in
    with inventory as (
      select i.value,i.value_hash
      from private.revision_inventory i
      join private.revision_storage s on s.revision_id=i.revision_id and s.generation=i.generation
      where versions and i.revision_id=revision and i.dimension=qs_inventory_page.dimension and i.question_count>0
      union all
      select legacy.value,private.qs_hash(legacy.value)
      from (
        select distinct case dimension when 'verb' then c.verb when 'tense' then c.tense when 'person' then c.person
          when 'polarity' then c.polarity when 'category' then c.category when 'pronounVariant' then c.pronoun_variant
          when 'subtopic' then coalesce(c.subtopic,'__unassigned') end as value
        from private.qs_candidates(revision,false,'{}') c where not versions
      ) legacy
    ), named as (
      select i.value,i.value_hash,case when dimension='subtopic' then
        case when i.value='__unassigned' then 'Senza sottoargomento'
        else coalesce(v.display_label,legacy_labels->>i.value,upper(left(i.value,1))||replace(substr(i.value,2),'-',' ')) end
      end as label
      from inventory i
      left join private.revision_filter_values v on versions and dimension='subtopic'
        and v.revision_id=revision and v.filter_key='subtopic'
        and v.value_hash=i.value_hash and v.value=i.value collate "C"
      where i.value is not null and (after_value is null or
        (left(i.value,120) collate "C",i.value_hash,i.value collate "C") >
        (left(after_value,120) collate "C",private.qs_hash(after_value),after_value collate "C"))
    )
    select n.value,n.label from named n
    where starts_with(n.value collate "C",prefix collate "C")
       or (dimension='subtopic' and strpos(lower(n.label collate "default"),lower(prefix))>0)
    order by left(n.value,120) collate "C",n.value_hash,n.value collate "C"
    limit page_size+1
  loop
    item_bytes := octet_length(to_jsonb(row.value)::text);
    if dimension='subtopic' then item_bytes := item_bytes+octet_length(to_jsonb(row.label)::text)+2; end if;
    if jsonb_array_length(values_json)=page_size or bytes+3*item_bytes>120000 then more:=true; exit; end if;
    values_json := values_json||jsonb_build_array(row.value);
    if dimension='subtopic' then labels_json := labels_json||jsonb_build_array(row.label); end if;
    last_value := row.value;
    bytes := bytes+item_bytes+2;
  end loop;
  if more and last_value is null then raise exception 'Valore troppo lungo per la pagina.' using errcode='54000'; end if;
  return jsonb_build_object('values',values_json,'nextValue',case when more then last_value end,'publicationToken',revision)
    || case when dimension='subtopic' then jsonb_build_object('labels',labels_json) else '{}'::jsonb end;
end $$;

notify pgrst,'reload schema';
