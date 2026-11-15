-- S-QS-05. Selective readers only: no population, activation, writer or FK change.
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Built-in immutable metadata hashes preserve ordinary invoker writes.
-- MD5 is only an index discriminator with exact text rechecks, never identity.
create index qs_legacy_verb_idx on public.revision_questions
  (revision_id,pg_catalog.md5(metadata->>'verb'),pg_catalog.md5(metadata->>'tense'),
   pg_catalog.md5(metadata->>'polarity'),pg_catalog.md5(metadata->>'person'),position)
  where metadata->>'verb' is not null;
create index qs_legacy_category_idx on public.revision_questions
  (revision_id,pg_catalog.md5(metadata->>'category'),pg_catalog.md5(metadata->>'subtopic'),
   pg_catalog.md5(metadata->>'pronounVariant'),position);

-- Owner/definer composition only. Never infer a backend from companion rows.
create function private.qs_read_revision(target uuid) returns uuid
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare revision uuid; storage private.revision_storage; summary private.revision_summaries;
begin
  select r.id into revision from public.quiz_editions e join public.edition_revisions r
    on r.id=e.active_revision_id and r.edition_id=e.id
    where e.id=target and e.visibility='published' and r.status='published' and r.schema_version=1;
  if revision is null then raise exception 'Gruppo non disponibile.' using errcode='P0002'; end if;
  select * into storage from private.revision_storage where revision_id=revision;
  if found and storage.backend='versions' then
    select * into summary from private.revision_summaries where revision_id=revision;
    if storage.state<>'ready' or storage.verified_at is null or not found or not summary.complete
      or summary.generation<>storage.generation or summary.rule_version<>'question-storage-v1'
      or summary.content_digest is distinct from storage.verified_digest
      or summary.question_count is distinct from storage.verified_count then
      raise exception 'Contenuti non ancora disponibili.' using errcode='55000';
    end if;
  end if;
  return revision;
end $$;

-- Narrow metadata source. The explicit backend argument is private composition,
-- not an application/test flag. Owner tests can inspect certified companions.
create function private.qs_candidates(target uuid, use_versions boolean, filters jsonb)
returns table(question_id text,type text,"position" bigint,category text,verb text,tense text,
  person text,polarity text,pronoun_variant text,subtopic text)
language plpgsql stable set search_path='' set statement_timeout='15s' as $$
begin
  return query
  select m.question_id,m.type,m.position,m.category,m.verb,m.tense,m.person,m.polarity,m.pronoun_variant,m.subtopic
  from private.revision_question_memberships m where use_versions and m.revision_id=target
    and (not filters?'verb' or (m.verb is not null and (case when jsonb_array_length(filters->'verb')=1 then private.qs_hash(m.verb)=private.qs_hash(filters->'verb'->>0) else private.qs_hash(m.verb)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'verb'))) end) and m.verb collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'verb'))))
    and (not filters?'tense' or ((case when jsonb_array_length(filters->'tense')=1 then private.qs_hash(m.tense)=private.qs_hash(filters->'tense'->>0) else private.qs_hash(m.tense)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'tense'))) end) and m.tense collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'tense'))))
    and (not filters?'person' or ((case when jsonb_array_length(filters->'person')=1 then private.qs_hash(m.person)=private.qs_hash(filters->'person'->>0) else private.qs_hash(m.person)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'person'))) end) and m.person collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'person'))))
    and (not filters?'polarity' or (m.tense<>'imperativo' and jsonb_array_length(filters->'polarity')>0) or ((case when jsonb_array_length(filters->'polarity')=1 then private.qs_hash(m.polarity)=private.qs_hash(filters->'polarity'->>0) else private.qs_hash(m.polarity)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'polarity'))) end) and m.polarity collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'polarity'))))
    and (not filters?'category' or ((case when jsonb_array_length(filters->'category')=1 then private.qs_hash(m.category)=private.qs_hash(filters->'category'->>0) else private.qs_hash(m.category)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'category'))) end) and m.category collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'category'))))
    and (not filters?'pronounVariant' or m.pronoun_variant collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'pronounVariant')))
    and (not filters?'subtopic' or (m.subtopic is null and filters->'subtopic'?'__unassigned') or (m.subtopic is not null and (case when jsonb_array_length(filters->'subtopic')=1 then private.qs_hash(m.subtopic)=private.qs_hash(filters->'subtopic'->>0) else private.qs_hash(m.subtopic)=any(array(select private.qs_hash(value) from jsonb_array_elements_text(filters->'subtopic'))) end) and m.subtopic collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'subtopic'))))
  union all
  select q.question_id,q.type,q.position::bigint,q.metadata->>'category',q.metadata->>'verb',q.metadata->>'tense',
    q.metadata->>'person',q.metadata->>'polarity',q.metadata->>'pronounVariant',q.metadata->>'subtopic'
  from public.revision_questions q where not use_versions and q.revision_id=target
    and (not filters?'verb' or (q.metadata->>'verb' is not null and (case when jsonb_array_length(filters->'verb')=1 then pg_catalog.md5(q.metadata->>'verb')=pg_catalog.md5(filters->'verb'->>0) else pg_catalog.md5(q.metadata->>'verb')=any(array(select pg_catalog.md5(value) from jsonb_array_elements_text(filters->'verb'))) end) and q.metadata->>'verb' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'verb'))))
    and (not filters?'tense' or ((case when jsonb_array_length(filters->'tense')=1 then pg_catalog.md5(q.metadata->>'tense')=pg_catalog.md5(filters->'tense'->>0) else pg_catalog.md5(q.metadata->>'tense')=any(array(select pg_catalog.md5(value) from jsonb_array_elements_text(filters->'tense'))) end) and q.metadata->>'tense' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'tense'))))
    and (not filters?'person' or q.metadata->>'person' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'person')))
    and (not filters?'polarity' or (q.metadata->>'tense'<>'imperativo' and jsonb_array_length(filters->'polarity')>0) or q.metadata->>'polarity' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'polarity')))
    and (not filters?'category' or ((case when jsonb_array_length(filters->'category')=1 then pg_catalog.md5(q.metadata->>'category')=pg_catalog.md5(filters->'category'->>0) else pg_catalog.md5(q.metadata->>'category')=any(array(select pg_catalog.md5(value) from jsonb_array_elements_text(filters->'category'))) end) and q.metadata->>'category' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'category'))))
    and (not filters?'pronounVariant' or q.metadata->>'pronounVariant' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'pronounVariant')))
    and (not filters?'subtopic' or (q.metadata->>'subtopic' is null and filters->'subtopic'?'__unassigned') or (q.metadata->>'subtopic' is not null and (case when jsonb_array_length(filters->'subtopic')=1 then pg_catalog.md5(q.metadata->>'subtopic')=pg_catalog.md5(filters->'subtopic'->>0) else pg_catalog.md5(q.metadata->>'subtopic')=any(array(select pg_catalog.md5(value) from jsonb_array_elements_text(filters->'subtopic'))) end) and q.metadata->>'subtopic' collate "C" in (select value collate "C" from jsonb_array_elements_text(filters->'subtopic'))));
end;
$$;

create function private.qs_check_filters(target uuid, use_versions boolean, filters jsonb) returns void
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare k text; v jsonb; family text; actual text;
begin
  if filters is null or jsonb_typeof(filters)<>'object' or octet_length(filters::text)>65536 then
    raise exception 'Filtri non validi.' using errcode='22023'; end if;
  select q.primary_category into actual from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id
    join public.quizzes q on q.id=e.quiz_id where r.id=target;
  family:=case when actual='conjugation' then 'conjugation' when actual='pronouns' then 'pronouns' else 'grammar' end;
  for k,v in select * from jsonb_each(filters) loop
    if k not in ('family','verb','tense','person','polarity','category','pronounVariant','subtopic')
      or jsonb_typeof(v)<>'array' or jsonb_array_length(v)=0 or exists(select 1 from jsonb_array_elements(v) x where jsonb_typeof(x)<>'string')
      or (select count(distinct x collate "C") from jsonb_array_elements_text(v) x)<>jsonb_array_length(v) then
      raise exception 'Filtri non validi.' using errcode='22023'; end if;
    if k='family' then
      if v<>jsonb_build_array(family) then raise exception 'Argomento non valido.' using errcode='22023'; end if;
    else
      if filters?'family' and ((family='conjugation' and k not in ('verb','tense','polarity'))
        or (family='pronouns' and k<>'category') or (family='grammar' and k not in ('category','subtopic'))) then
        raise exception 'Filtri non compatibili con l’argomento.' using errcode='22023'; end if;
      if (k='subtopic' and family<>'grammar') or (k='polarity' and family<>'conjugation') or (k='subtopic' and not exists(select 1 from private.qs_candidates(target,use_versions,'{}') c where c.subtopic is not null)) then
        raise exception 'Filtro non disponibile.' using errcode='22023'; end if;
      if exists(select 1 from jsonb_array_elements_text(v) wanted where not exists(
        select 1 from private.qs_candidates(target,use_versions,jsonb_build_object(k,jsonb_build_array(wanted))) c where k<>'polarity' or c.polarity collate "C"=wanted collate "C")) then
        raise exception 'Il filtro contiene un valore non disponibile.' using errcode='22023'; end if;
    end if;
  end loop;
  if filters?'family' and family='grammar' and jsonb_array_length(coalesce(filters->'category','[]'))<>1 then
    raise exception 'Scegli una categoria per gli esercizi generali.' using errcode='22023'; end if;
end $$;

-- Metadata-only coverage/selection plan, never exposed publicly. All eligible
-- blocks are checked before a numerical attempt can discard any of them.
-- Block kind is structural: authored verb/category strings are never markers.
create function private.qs_blocks(target uuid,use_versions boolean,filters jsonb)
returns table(block jsonb,size integer,first_position bigint,is_independent boolean)
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare b record; slots text[]; policy text; verbs text[]; tenses text[]; v text; t text; p text;
begin
  perform private.qs_check_filters(target,use_versions,filters);
  select coalesce(settings->>'questionSelection','one-per-slot') into policy from public.edition_revisions where id=target;
  for b in select c.verb,c.tense,c.polarity,c.category,min(c.position) first_position,
    array_agg(distinct c.person) persons,array_agg(distinct c.pronoun_variant) variants,count(*) n
    from private.qs_candidates(target,use_versions,filters) c
    group by c.verb,c.tense,c.polarity,c.category order by min(c.position)
  loop
    is_independent:=false;
    if b.verb is not null then
      if b.tense in ('gerundio','participio passato') then
        if b.n<>1 or b.persons<>array[null::text] then raise exception 'Forma impersonale non completa.' using errcode='22023'; end if;
        size:=1;
      else
        slots:=case when b.tense='imperativo' then array['tu','Lei','noi','voi'] else array['io','tu','lui/lei','noi','voi','loro'] end;
        if not slots<@b.persons or (b.tense='imperativo' and (lower(b.verb) in ('potere','dovere','bastare','appartenere') or b.polarity not in ('affirmative','negative'))) then
          raise exception 'La selezione non copre tutte le persone.' using errcode='22023'; end if;
        size:=cardinality(slots);
      end if;
      block:=jsonb_build_array(b.verb,b.tense,b.polarity);
    elsif policy='one-per-slot' and b.category in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') then
      if not array['io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine']<@b.variants then
        raise exception 'La selezione non copre tutte le varianti.' using errcode='22023'; end if;
      size:=8;block:=jsonb_build_array(b.category);
    else size:=b.n::integer;block:=jsonb_build_array(b.category);is_independent:=true;
    end if;
    first_position:=b.first_position;return next;
  end loop;
  -- Explicit cross-product requirements include wholly absent combinations.
  if filters?'verb' or filters?'tense' then
    select case when filters?'verb' then array(select jsonb_array_elements_text(filters->'verb')) else array_agg(distinct c.verb) filter(where c.verb is not null) end,
      case when filters?'tense' then array(select jsonb_array_elements_text(filters->'tense')) else array_agg(distinct c.tense) filter(where c.tense is not null) end
      into verbs,tenses from private.qs_candidates(target,use_versions,filters) c;
    foreach v in array coalesce(verbs,'{}') loop foreach t in array coalesce(tenses,'{}') loop
      if t='imperativo' and lower(v) in ('potere','dovere','bastare','appartenere') then continue; end if;
      for p in select case when t='imperativo' then x else null end from unnest(case when t='imperativo'
        then case when filters?'polarity' then array(select jsonb_array_elements_text(filters->'polarity')) else array['affirmative','negative'] end else array['single'] end) x loop
        if not exists(select 1 from private.qs_candidates(target,use_versions,filters) c where c.verb=v and c.tense=t and c.polarity is not distinct from p) then
          raise exception 'Combinazione non completa.' using errcode='22023'; end if;
      end loop;
    end loop;end loop;
  end if;
  if policy='one-per-slot' and exists(select 1 from jsonb_array_elements_text(coalesce(filters->'category','[]')) x
    where x in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed') and not exists(
      select 1 from private.qs_candidates(target,use_versions,filters) c where c.category=x)) then
    raise exception 'Categoria non completa.' using errcode='22023'; end if;
end $$;

-- Preserve the existing 6/1 proportional algorithm and 6/4/1 feasible include/
-- skip algorithm. Candidate draws happen afterwards and are independent.
create function private.qs_choose_blocks(blocks jsonb,requested integer) returns jsonb
language plpgsql volatile set search_path='' set statement_timeout='15s' as $$
declare result jsonb:='[]'; b jsonb; personal integer; impersonal integer; lower_p integer; upper_p integer;
  ideal double precision; chosen integer; remaining integer:=requested; sizes integer[]; reachable boolean[][]; n integer; i integer; s integer; inc boolean; skip boolean;
begin
  if requested is null then return blocks; end if;
  if exists(select 1 from jsonb_array_elements(blocks) x where (x->>'independent')::boolean) then
    raise exception 'Numero di domande non configurabile.' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(blocks) x where (x->>'size')::integer=4) then
    select jsonb_agg(x order by random()) into blocks from jsonb_array_elements(blocks) x;
    select array_agg((x->>'size')::integer order by ord) into sizes from jsonb_array_elements(blocks) with ordinality t(x,ord);
    n:=cardinality(sizes);reachable:=array_fill(false,array[n+1,requested+1]);reachable[n+1][1]:=true;
    for i in reverse n..1 loop for s in 0..requested loop
      reachable[i][s+1]:=reachable[i+1][s+1] or (s>=sizes[i] and reachable[i+1][s-sizes[i]+1]);
    end loop;end loop;
    if not reachable[1][requested+1] then raise exception 'Numero di domande non disponibile.' using errcode='22023'; end if;
    for i in 1..n loop
      inc:=remaining>=sizes[i] and reachable[i+1][remaining-sizes[i]+1];skip:=reachable[i+1][remaining+1];
      if inc and (not skip or random()<0.5) then result:=result||jsonb_build_array(blocks->(i-1));remaining:=remaining-sizes[i];end if;
    end loop;
  else
    select count(*) filter(where (x->>'size')::integer=6),count(*) filter(where (x->>'size')::integer=1)
      into personal,impersonal from jsonb_array_elements(blocks) x;
    ideal:=requested*personal::double precision/(6*personal+impersonal);
    select max(p) filter(where p<=ideal),min(p) filter(where p>=ideal) into lower_p,upper_p
      from generate_series(0,least(personal,requested/6)) p where requested-6*p between 0 and impersonal;
    if lower_p is null and upper_p is null then raise exception 'Numero di domande non disponibile.' using errcode='22023';end if;
    lower_p:=coalesce(lower_p,upper_p);upper_p:=coalesce(upper_p,lower_p);
    chosen:=case when lower_p=upper_p then lower_p when random()<(ideal-lower_p)/(upper_p-lower_p) then upper_p else lower_p end;
    select coalesce(jsonb_agg(x),'[]') into result from (
      (select x from jsonb_array_elements(blocks) x where (x->>'size')::integer=6 order by random() limit chosen)
      union all (select x from jsonb_array_elements(blocks) x where (x->>'size')::integer=1 order by random() limit requested-6*chosen)) picked;
  end if;
  return result;
end $$;

create function private.qs_selection_ids(target uuid,use_versions boolean,filters jsonb,attempt_size jsonb default '"all"') returns text[]
language plpgsql volatile security definer set search_path='' set statement_timeout='15s' as $$
declare blocks jsonb; chosen jsonb; independent boolean; requested integer; ids text[]; total bigint; policy text;
begin
  if attempt_size not in ('12','24','48','"all"') or attempt_size is null then raise exception 'Numero di domande non valido.' using errcode='22023';end if;
  select coalesce(jsonb_agg(jsonb_build_object('block',b.block,'size',b.size,'independent',b.is_independent) order by b.first_position),'[]'),coalesce(sum(b.size),0),
    coalesce(bool_and(b.is_independent),false) into blocks,total,independent from private.qs_blocks(target,use_versions,filters) b;
  if total=0 then raise exception 'Nessuna domanda disponibile.' using errcode='22023';end if;
  if attempt_size<>'"all"' then requested:=attempt_size::text::integer;end if;
  if (requested is null and total>5000) then raise exception 'Seleziona meno domande.' using errcode='54000';end if;
  if not independent and requested is not null and exists(select 1 from jsonb_array_elements(blocks) x where ((x->>'independent')::boolean or (x->>'size')::integer not in (1,4,6))) then
    raise exception 'Numero di domande non configurabile.' using errcode='22023';end if;
  select coalesce(settings->>'questionSelection','one-per-slot') into policy from public.edition_revisions where id=target;
  if independent then
    select array_agg(c.question_id order by c.position) into ids from (
      select question_id,position from private.qs_candidates(target,use_versions,filters) order by random() limit coalesce(requested,total)::bigint) c;
  else
    chosen:=private.qs_choose_blocks(blocks,requested);
    select array_agg(q.question_id order by q.position) into ids from (
      select c.*,(x->>'independent')::boolean is_independent,row_number() over(partition by case when c.verb is not null then jsonb_build_array(c.verb,c.tense,c.polarity)
        else jsonb_build_array(c.category) end,coalesce(c.person,c.pronoun_variant,'single') order by random()) n
      from private.qs_candidates(target,use_versions,filters) c
      join jsonb_array_elements(chosen) x on x->'block'=case when c.verb is not null then jsonb_build_array(c.verb,c.tense,c.polarity) else jsonb_build_array(c.category) end
    ) q where q.n=1 or q.is_independent;
  end if;
  return ids;
end $$;

-- Protected public-content primitive: no key join and no internal identifiers.
create function private.qs_public_items(target uuid,use_versions boolean,ids text[]) returns jsonb
language sql stable security definer set search_path='' set statement_timeout='15s' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,'metadata',q.metadata,'options',q.options)) order by q.position),'[]')
  from (
    select m.question_id,v.type,v.prompt,v.metadata,v.options,m.position from unnest(ids) i(id)
      join private.revision_question_memberships m on use_versions and m.revision_id=target and m.question_id=i.id
      join private.question_versions v on v.version_id=m.version_id and v.edition_id=m.edition_id
    union all select q.question_id,q.type,q.prompt,q.metadata,q.options,q.position::bigint from unnest(ids) i(id)
      join public.revision_questions q on not use_versions and q.revision_id=target and q.question_id=i.id
  ) q where cardinality(ids) between 1 and 5000
$$;

create function public.qs_select_attempt(target uuid,filters jsonb default '{}',attempt_size jsonb default '"all"',expected_revision uuid default null,expected_count integer default null) returns jsonb
language plpgsql volatile security definer set search_path='' set statement_timeout='15s' as $$
declare revision uuid; versions boolean; ids text[]; items jsonb; result jsonb;
begin
  revision:=private.qs_read_revision(target);
  if expected_revision is not null and revision<>expected_revision then raise exception 'Il gruppo è cambiato. Aggiorna la selezione.' using errcode='40001';end if;
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;
  ids:=private.qs_selection_ids(revision,versions,filters,attempt_size);
  if expected_count is not null and cardinality(ids)<>expected_count then raise exception 'La selezione è cambiata.' using errcode='40001';end if;
  items:=private.qs_public_items(revision,versions,ids);
  if jsonb_array_length(items)<>cardinality(ids) then raise exception 'Contenuti non disponibili.' using errcode='55000';end if;
  select jsonb_build_object('revisionId',revision,'edition',jsonb_build_object('id',e.id,'number',e.number,'title',r.title),'settings',r.settings,'questions',items) into result
    from public.quiz_editions e join public.edition_revisions r on r.id=revision where e.id=target;
  if octet_length(result::text)>=4194304 then raise exception 'Seleziona meno domande.' using errcode='54000';end if;
  -- Volatile wrapper must explicitly detect a publication between statements.
  if private.qs_read_revision(target)<>revision then raise exception 'Il gruppo è cambiato.' using errcode='40001';end if;
  return result;
end $$;

create function public.qs_prepare(target uuid,filters jsonb default '{}',attempt_size jsonb default '"all"') returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare revision uuid; versions boolean; blocks jsonb; total bigint; independent boolean; sizes jsonb:='[]'; s integer; selected bigint; result jsonb;
begin
  revision:=private.qs_read_revision(target);
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;
  if attempt_size is null or attempt_size not in ('12','24','48','"all"') then raise exception 'Numero di domande non valido.' using errcode='22023';end if;
  select coalesce(jsonb_agg(jsonb_build_object('block',b.block,'size',b.size,'independent',b.is_independent) order by b.first_position),'[]'),coalesce(sum(b.size),0),coalesce(bool_and(b.is_independent),false)
    into blocks,total,independent from private.qs_blocks(revision,versions,filters) b;
  if total=0 then raise exception 'Nessuna domanda disponibile.' using errcode='22023';end if;
  foreach s in array array[12,24,48] loop
    if independent then sizes:=sizes||to_jsonb(s);elsif not exists(select 1 from jsonb_array_elements(blocks) x where ((x->>'independent')::boolean or (x->>'size')::integer not in (1,4,6))) then
      begin perform private.qs_choose_blocks(blocks,s);sizes:=sizes||to_jsonb(s);exception when sqlstate '22023' then null;end;
    end if;
  end loop;
  sizes:=sizes||'"all"'::jsonb;
  if not sizes @> jsonb_build_array(attempt_size) then raise exception 'Numero di domande non disponibile.' using errcode='22023';end if;
  selected:=case when attempt_size='"all"' then total when independent then least(total,attempt_size::text::integer) else attempt_size::text::integer end;
  result:=jsonb_build_object('publicationToken',revision,'eligibleCount',total,'selectedCount',selected,'availableSizes',sizes,'independentSize',independent,'dimensions',case when exists(select 1 from private.qs_candidates(revision,versions,'{}') c where c.verb is not null) then
      case when exists(select 1 from private.qs_candidates(revision,versions,'{}') c where c.tense='imperativo') then '["verb","tense","polarity"]'::jsonb else '["verb","tense"]'::jsonb end
      when exists(select 1 from private.qs_candidates(revision,versions,'{}') c where c.category in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed','reflexive-unstressed','reflexive-stressed','ne','reflexive-ne')) then '["category"]'::jsonb
      when exists(select 1 from private.qs_candidates(revision,versions,'{}') c where c.subtopic is not null) then '["subtopic"]'::jsonb else '[]'::jsonb end);
  return result;
end $$;

-- Cursor fields contain only already public values, not internal hashes. SQL
-- validates query binding; server adapters encode them opaquely for HTTP.
create function public.qs_inventory_page(target uuid,dimension text,prefix text default '',after_value text default null,page_size integer default 100,expected_revision uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare revision uuid; versions boolean; values_json jsonb:='[]'; row record; bytes integer:=0; more boolean:=false; last_value text;
begin
  if dimension not in ('verb','tense','person','polarity','category','pronounVariant','subtopic') or dimension is null
    or prefix is null or length(prefix)>120 or page_size is null or page_size not between 1 and 100 then raise exception 'Richiesta non valida.' using errcode='22023';end if;
  revision:=private.qs_read_revision(target);
  if expected_revision is not null and revision<>expected_revision then raise exception 'Il gruppo è cambiato.' using errcode='40001';end if;
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;
  for row in select value from (
      select i.value from private.revision_inventory i join private.revision_storage r on r.revision_id=i.revision_id and i.generation=r.generation
        where versions and i.revision_id=revision and i.dimension=qs_inventory_page.dimension and i.question_count>0
      union all select distinct case dimension when 'verb' then c.verb when 'tense' then c.tense when 'person' then c.person
        when 'polarity' then c.polarity when 'category' then c.category when 'pronounVariant' then c.pronoun_variant when 'subtopic' then coalesce(c.subtopic,'__unassigned') end
        from private.qs_candidates(revision,false,'{}') c where not versions
    ) inventory where value is not null and starts_with(value collate "C",prefix collate "C") and (after_value is null or (left(value,120) collate "C",private.qs_hash(value),value collate "C")>(left(after_value,120) collate "C",private.qs_hash(after_value),after_value collate "C"))
    order by left(value,120) collate "C",private.qs_hash(value),value collate "C" limit page_size+1
  loop
    if jsonb_array_length(values_json)=page_size or bytes+3*octet_length(to_jsonb(row.value)::text)>120000 then more:=true;exit;end if;
    values_json:=values_json||jsonb_build_array(row.value);last_value:=row.value;bytes:=bytes+octet_length(to_jsonb(row.value)::text)+2;
  end loop;
  if more and last_value is null then raise exception 'Valore troppo lungo per la pagina.' using errcode='54000';end if;
  return jsonb_build_object('values',values_json,'nextValue',case when more then last_value end,'publicationToken',revision);
end $$;

create function public.qs_catalog_page(category text default null,after_slug text default '',after_number integer default 0,page_size integer default 50,selected_slug text default null) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare result jsonb:='[]'; row record; more boolean:=false; last_slug text; last_number integer; item jsonb;
begin
  if page_size is null or page_size not between 1 and 50 or after_slug is null or after_number is null then raise exception 'Pagina non valida.' using errcode='22023';end if;
  for row in select q.slug,q.title quiz_title,q.description,q.level,q.primary_category,q.catalog_metadata,e.id,e.number,e.display_name,r.id revision,r.title,coalesce(s.backend,'legacy') backend,
    case when coalesce(s.backend,'legacy')='legacy' then (select count(*) from public.revision_questions x where x.revision_id=r.id) else z.question_count end question_count
    from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id and e.visibility='published'
    join public.edition_revisions r on r.id=e.active_revision_id and r.edition_id=e.id and r.status='published'
    left join private.revision_storage s on s.revision_id=r.id
    left join private.revision_summaries z on z.revision_id=r.id and z.complete and z.generation=s.generation
      and z.rule_version='question-storage-v1' and z.content_digest=s.verified_digest and z.question_count=s.verified_count
    where (selected_slug is null or q.slug collate "C"=selected_slug collate "C") and (category is null or q.primary_category collate "C"=category collate "C")
      and (q.slug collate "C",e.number)>(after_slug collate "C",after_number)
      and (coalesce(s.backend,'legacy')='legacy' or (s.state='ready' and s.verified_at is not null and z.revision_id is not null))
    order by q.slug collate "C",e.number limit page_size+1
  loop
    item:=jsonb_build_object('id',row.id,'slug',row.slug,'quizTitle',row.quiz_title,'description',row.description,'level',row.level,'category',row.primary_category,'number',row.number,'displayName',row.display_name,'title',row.title,'questionCount',row.question_count,'topic',case when jsonb_typeof(row.catalog_metadata->'topic')='string' then row.catalog_metadata->>'topic' else null end,'categories',case when row.primary_category='conjugation' then '[]'::jsonb when row.primary_category like 'grammar:%' then jsonb_build_array(substr(row.primary_category,9)) else
      (select coalesce(jsonb_agg(value order by value),'[]') from (select distinct c.category value from private.qs_candidates(row.revision,false,'{}') c where row.backend='legacy' and c.category is not null union all select i.value from private.revision_inventory i join private.revision_storage r on r.revision_id=i.revision_id and r.generation=i.generation where row.backend='versions' and i.revision_id=row.revision and i.dimension='category' and i.question_count>0) cats) end);
    if jsonb_array_length(result)=page_size or octet_length((result||jsonb_build_array(item))::text)+2*octet_length(to_jsonb(row.slug)::text)>120000 then more:=true;exit;end if;
    if row.question_count>0 then result:=result||jsonb_build_array(item);end if;
    last_slug:=row.slug;last_number:=row.number;
  end loop;
  if more and last_slug is null then raise exception 'Gruppo troppo grande per la pagina.' using errcode='54000';end if;
  return jsonb_build_object('groups',result,'next',case when more then jsonb_build_object('slug',last_slug,'number',last_number) end);
end $$;

create function public.qs_study_items(verb text,tenses text[]) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare target constant uuid:='30000000-0000-4000-8000-000000000001';revision uuid;versions boolean;ids text[];result jsonb; filters jsonb;
begin
  if verb is null or length(verb) not between 1 and 200 or tenses is null or cardinality(tenses) not between 1 and 24
    or exists(select 1 from unnest(tenses) t where t is null or length(t) not between 1 and 200)
    or (select count(distinct t collate "C") from unnest(tenses) t)<>cardinality(tenses) then raise exception 'Seleziona un verbo e i tempi.' using errcode='22023';end if;
  revision:=private.qs_read_revision(target);
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;
  filters:=jsonb_build_object('verb',jsonb_build_array(verb),'tense',to_jsonb(tenses));
  perform private.qs_check_filters(revision,versions,filters);
  -- A bounded probe detects overflow without silently selecting the first page.
  select array_agg(c.question_id order by c.position) into ids from (select * from private.qs_candidates(revision,versions,filters) order by position limit 1001) c;
  if cardinality(ids)>1000 then raise exception 'Seleziona meno tempi verbali.' using errcode='54000';end if;
  if ids is null then raise exception 'Forme non disponibili.' using errcode='22023';end if;
  if exists(select 1 from private.qs_candidates(revision,versions,filters) c where c.type<>'text-input') then raise exception 'Forme non disponibili.' using errcode='22023';end if;
  select jsonb_agg(jsonb_build_object('question_id',q.question_id,'type',q.type,'metadata',q.metadata,'acceptedAnswers',q.accepted_answers) order by q.position) into result
    from private.qs_attempt_items(target,revision,ids) q;
  if jsonb_array_length(result)<>cardinality(ids) then raise exception 'Forme non disponibili.' using errcode='55000';end if;
  if octet_length(result::text)>262144 then raise exception 'Seleziona meno tempi verbali.' using errcode='54000';end if;
  return jsonb_build_object('publicationToken',revision,'items',result);
end $$;

revoke all on function private.qs_read_revision(uuid),private.qs_candidates(uuid,boolean,jsonb),private.qs_check_filters(uuid,boolean,jsonb),
  private.qs_blocks(uuid,boolean,jsonb),private.qs_choose_blocks(jsonb,integer),private.qs_selection_ids(uuid,boolean,jsonb,jsonb),private.qs_public_items(uuid,boolean,text[])
  from public,anon,authenticated,service_role;
revoke all on function public.qs_select_attempt(uuid,jsonb,jsonb,uuid,integer),public.qs_study_items(text,text[]),
  public.qs_prepare(uuid,jsonb,jsonb),public.qs_inventory_page(uuid,text,text,text,integer,uuid),public.qs_catalog_page(text,text,integer,integer,text)
  from public,anon,authenticated,service_role;
grant execute on function public.qs_select_attempt(uuid,jsonb,jsonb,uuid,integer),public.qs_study_items(text,text[]) to service_role;
grant execute on function public.qs_prepare(uuid,jsonb,jsonb),public.qs_inventory_page(uuid,text,text,text,integer,uuid),public.qs_catalog_page(text,text,integer,integer,text) to anon,authenticated;

-- Fixed study availability, metadata only; not a generic answer endpoint.
create function public.qs_study_availability(verb text) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare revision uuid;versions boolean;result jsonb;
begin
  if verb is null or length(verb) not between 1 and 200 then raise exception 'Verbo non valido.' using errcode='22023';end if;
  revision:=private.qs_read_revision('30000000-0000-4000-8000-000000000001');
  select coalesce((select backend='versions' from private.revision_storage where revision_id=revision),false) into versions;
  select coalesce(jsonb_agg(t.tense order by t.position),'[]') into result from (
    select c.tense,min(c.position) position from private.qs_candidates(revision,versions,jsonb_build_object('verb',jsonb_build_array(verb))) c
    group by c.tense having (c.tense in ('gerundio','participio passato') and count(*)=1)
      or (c.tense='imperativo' and count(distinct (c.person,c.polarity))=8)
      or (c.tense not in ('imperativo','gerundio','participio passato') and count(distinct c.person)=6)
  ) t;
  if jsonb_array_length(result)=0 then raise exception 'Verbo non disponibile.' using errcode='22023';end if;
  return jsonb_build_object('tenses',result,'publicationToken',revision);
end $$;
revoke all on function public.qs_study_availability(text) from public,anon,authenticated,service_role;
grant execute on function public.qs_study_availability(text) to anon,authenticated;

create function public.qs_categories_page(after_id text default '',page_size integer default 100) returns jsonb
language plpgsql stable security definer set search_path='' set statement_timeout='15s' as $$
declare result jsonb:='[]';item record;last_value text;more boolean:=false;
begin
  if after_id is null or page_size is null or page_size not between 1 and 100 then raise exception 'Pagina non valida.' using errcode='22023';end if;
  for item in select distinct q.primary_category collate "C" value from public.quizzes q join public.quiz_editions e on e.quiz_id=q.id and e.visibility='published'
    join public.edition_revisions r on r.id=e.active_revision_id and r.edition_id=e.id and r.status='published'
    left join private.revision_storage s on s.revision_id=r.id left join private.revision_summaries z on z.revision_id=r.id
    where q.primary_category collate "C">after_id collate "C" and
      ((coalesce(s.backend,'legacy')='legacy' and exists(select 1 from public.revision_questions x where x.revision_id=r.id))
       or (s.backend='versions' and s.state='ready' and s.verified_at is not null and z.complete and z.generation=s.generation
         and z.rule_version='question-storage-v1' and z.content_digest=s.verified_digest and z.question_count=s.verified_count and z.question_count>0))
    order by 1 limit page_size+1
  loop
    if jsonb_array_length(result)=page_size or octet_length((result||jsonb_build_array(item.value))::text)+octet_length(to_jsonb(item.value)::text)>126000 then more:=true;exit;end if;
    result:=result||jsonb_build_array(item.value);last_value:=item.value;
  end loop;
  if more and last_value is null then raise exception 'Categoria troppo lunga.' using errcode='54000';end if;
  return jsonb_build_object('values',result,'nextValue',case when more then last_value end);
end $$;
revoke all on function public.qs_categories_page(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.qs_categories_page(text,integer) to anon,authenticated;
