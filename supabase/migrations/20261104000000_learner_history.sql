-- Read-only owner projections. No policy/grant widening on underlying tables.
-- The extra UUID key supports deterministic pagination for equal timestamps.
create index attempts_user_history_idx on public.attempts(user_id, submitted_at desc, id desc);

create function public.list_my_attempts(before_time timestamptz default null, before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  if not coalesce(private.is_approved_learner(),false) then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  if (before_time is null) <> (before_id is null) or not coalesce(isfinite(before_time),true) then
    raise exception 'Pagina non valida.' using errcode='22023';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(p) order by p.submitted_at desc,p.id desc),'[]'::jsonb) from (
    select a.id,a.edition_id,a.submitted_at,a.item_count,a.correct_count,r.title,r.number as revision_number,e.number as group_number,q.title as family_title
    from public.attempts a join public.edition_revisions r on r.id=a.revision_id and r.edition_id=a.edition_id
    join public.quiz_editions e on e.id=a.edition_id join public.quizzes q on q.id=e.quiz_id
    where a.user_id=auth.uid() and (before_time is null or (a.submitted_at,a.id)<(before_time,before_id))
    order by a.submitted_at desc,a.id desc limit 21
  ) p);
end;
$$;

create function public.get_my_attempt(target_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  if not coalesce(private.is_approved_learner(),false) then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  -- Only keys for questions actually answered in this caller's completed attempt.
  -- No active-revision/visibility join: retained historical snapshots remain usable.
  return (select jsonb_build_object('id',a.id,'edition_id',a.edition_id,'title',r.title,'group_number',e.number,'family_title',family.title,
    'revision_number',r.number,'submitted_at',a.submitted_at,'item_count',a.item_count,'correct_count',a.correct_count,
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',q.question_id,'type',q.type,'prompt',q.prompt,
      'position',aa.position,'options',q.options,'option_order',aa.option_order,'answer',aa.response,
      'correct',aa.is_correct,'correct_answers',case when q.type='multiple-choice' then jsonb_build_array(k.correct_option_id) else to_jsonb(k.accepted_answers) end,
      'explanation',k.explanation) order by aa.position)
    from public.attempt_answers aa
    join public.revision_questions q on q.revision_id=aa.revision_id and q.question_id=aa.question_id
    join public.revision_answer_keys k on k.revision_id=q.revision_id and k.question_id=q.question_id and k.type=q.type
    where aa.attempt_id=a.id and aa.revision_id=a.revision_id),'[]'::jsonb))
    from public.attempts a join public.edition_revisions r on r.id=a.revision_id and r.edition_id=a.edition_id and r.status='published'
    join public.quiz_editions e on e.id=a.edition_id join public.quizzes family on family.id=e.quiz_id
    where a.id=target_id and a.user_id=auth.uid());
end;
$$;

create function public.get_my_progress()
returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '15s' as $$
begin
  if not coalesce(private.is_approved_learner(),false) then
    raise exception 'Operazione non autorizzata.' using errcode='42501';
  end if;
  return (with owned as (
    select a.id,a.edition_id,a.revision_id,a.item_count,a.correct_count,a.submitted_at from public.attempts a where a.user_id=auth.uid()
  ), grouped as (
    select a.edition_id,count(*) as attempts,sum(a.item_count) as total,sum(a.correct_count) as correct,max(a.submitted_at) as latest
    from owned a group by a.edition_id
  ) select jsonb_build_object('attempts',(select count(*) from owned),
    'total',coalesce((select sum(item_count) from owned),0),'correct',coalesce((select sum(correct_count) from owned),0),
    'latest',(select max(submitted_at) from owned),
    'groups',coalesce((select jsonb_agg(jsonb_build_object('edition_id',g.edition_id,'title',r.title,'group_number',e.number,'family_title',family.title,
      'attempts',g.attempts,'total',g.total,'correct',g.correct,'latest',g.latest) order by g.latest desc,g.edition_id desc)
    from grouped g join public.quiz_editions e on e.id=g.edition_id join public.quizzes family on family.id=e.quiz_id join lateral (
      select er.title from owned a join public.edition_revisions er on er.id=a.revision_id and er.edition_id=a.edition_id
      where a.edition_id=g.edition_id order by a.submitted_at desc,a.id desc limit 1
    ) r on true),'[]'::jsonb)));
end;
$$;

revoke all on function public.list_my_attempts(timestamptz,uuid), public.get_my_attempt(uuid), public.get_my_progress() from public, anon, authenticated, service_role;
grant execute on function public.list_my_attempts(timestamptz,uuid), public.get_my_attempt(uuid), public.get_my_progress() to authenticated;
