-- S-QS-08: preserve complete coverage/cursors; avoid a revision-wide scan
-- per slot caused by the mixed pronoun/conjugation OR. Existing bounded hash
-- indexes accelerate each branch; exact authored-value predicates remain.
-- CREATE OR REPLACE preserves the existing owner and revoked EXECUTE ACLs.
-- No row, grant, publication guard, certificate digest format or timeout changes.
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function private.qs_cert_slots(target uuid, after_key jsonb default null, page_size integer default 500)
returns table(work_key jsonb,candidate_count bigint,required_count integer)
language sql stable set search_path='' set statement_timeout='60s' as $$
 with pairs as (
  select distinct verb,tense from private.revision_question_memberships where revision_id=target and verb is not null
  union
  select v.value,t.value from private.revision_filter_values v join private.revision_filter_values t
   on t.revision_id=v.revision_id and t.filter_key='tense' where v.revision_id=target and v.filter_key='verb'
 ), blocks as (
  select case when tense='imperativo' then 'imperative-four-person' when tense in ('gerundio','participio passato') then 'impersonal-single-form' else 'personal-six-person' end kind,
   jsonb_build_array(verb,tense,p.polarity) block,
   case when tense='imperativo' then array['tu','Lei','noi','voi'] when tense in ('gerundio','participio passato') then array['single'] else array['io','tu','lui/lei','noi','voi','loro'] end slots
  from pairs cross join lateral unnest(case when tense='imperativo' then array['affirmative','negative'] else array[null::text] end) p(polarity)
  where not(tense='imperativo' and lower(verb) in ('potere','dovere','bastare','appartenere'))
  union all
  select 'pronouns',jsonb_build_array(category),array['io','tu','lui','lei','noi','voi','loro-masculine','loro-feminine'] from (
   select distinct category from private.revision_question_memberships where revision_id=target
   union select value from private.revision_filter_values where revision_id=target and filter_key='category'
  ) c where category in ('direct-unstressed','direct-stressed','indirect-unstressed','indirect-stressed')
 ), keys as (
  select jsonb_build_array(kind,block,slot) work_key,kind,block,slot,cardinality(slots) required_count
  from blocks cross join lateral unnest(slots) s(slot)
 ), page as materialized (
  select * from keys where after_key is null or work_key>after_key order by work_key limit page_size
 ) select work_key,
 case when kind='pronouns' then
  (select count(*) from private.revision_question_memberships m where m.revision_id=target
   and private.qs_hash(m.category)=private.qs_hash(block->>0) and m.category=block->>0
   and m.pronoun_variant=slot)
 else
  (select count(*) from private.revision_question_memberships m where m.revision_id=target
   and m.verb is not null
   and private.qs_hash(m.verb)=private.qs_hash(block->>0) and m.verb=block->>0
   and private.qs_hash(m.tense)=private.qs_hash(block->>1) and m.tense=block->>1
   and m.polarity is not distinct from block->>2 and coalesce(m.person,'single')=slot)
 end, required_count from page;
$$;
