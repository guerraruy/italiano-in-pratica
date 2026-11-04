-- Operational counters only. No application rows or existing grants are changed.
create table private.abuse_counters (
  bucket text not null check (bucket ~ '^[a-f0-9]{64}$'),
  window_seconds integer not null check (window_seconds between 1 and 86400),
  window_start bigint not null,
  hits integer not null check (hits >= 1),
  expires_at timestamptz not null,
  primary key (bucket, window_seconds)
);
alter table private.abuse_counters enable row level security;
revoke all on private.abuse_counters from public, anon, authenticated, service_role;
create index abuse_counters_expiry on private.abuse_counters(expires_at);

-- Bounded maintenance: also callable by a trusted operator during idle periods.
create function public.cleanup_abuse_counters() returns integer
language plpgsql security definer set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare removed integer;
begin
  with expired as (
    select bucket, window_seconds from private.abuse_counters
    where expires_at <= clock_timestamp() order by expires_at limit 100
    for update skip locked
  )
  delete from private.abuse_counters c using expired e
  where c.bucket=e.bucket and c.window_seconds=e.window_seconds;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

-- One upsert locks the row across every function instance/connection. Database
-- time is sampled after acquiring a per-bucket lock, including at boundaries.
create function public.consume_abuse_limit(bucket_key text, max_requests integer, seconds integer)
returns table(allowed boolean, retry_after integer)
language plpgsql security definer set search_path = '' set statement_timeout = '3s' set lock_timeout = '1s'
as $$
declare current_second bigint; starts bigint; count_now integer;
begin
  if bucket_key is null or bucket_key !~ '^[a-f0-9]{64}$'
     or max_requests is null or max_requests not between 1 and 100000
     or seconds is null or seconds not between 1 and 86400 then
    raise exception 'Invalid quota parameters' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(bucket_key || ':' || seconds::text, 0));
  current_second := floor(extract(epoch from clock_timestamp()));
  starts := (current_second / seconds) * seconds;
  insert into private.abuse_counters as c(bucket, window_seconds, window_start, hits, expires_at)
  values(bucket_key, seconds, starts, 1, to_timestamp(starts + seconds + 86400))
  on conflict (bucket, window_seconds) do update set
    window_start=excluded.window_start,
    hits=case when c.window_start=excluded.window_start then least(c.hits + 1, max_requests + 1) else 1 end,
    expires_at=excluded.expires_at
  returning hits into count_now;
  perform public.cleanup_abuse_counters();
  return query select count_now <= max_requests,
    case when count_now <= max_requests then 0 else (starts + seconds - current_second)::integer end;
end;
$$;
revoke all on function public.consume_abuse_limit(text,integer,integer) from public, anon, authenticated;
revoke all on function public.cleanup_abuse_counters() from public, anon, authenticated;
grant execute on function public.consume_abuse_limit(text,integer,integer) to service_role;
grant execute on function public.cleanup_abuse_counters() to service_role;
