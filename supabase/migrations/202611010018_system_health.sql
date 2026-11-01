-- System health: heartbeats written by the authenticated cron workers and the host backup, and an
-- operator-only summary of the queues that need attention. Alerts are e-mailed by /api/cron/saude.

create table public.system_heartbeats (
  job text primary key check (job ~ '^[a-z_]{2,40}$'),
  last_run_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_error text check (length(last_error) <= 200),
  details jsonb not null default '{}'::jsonb
);
alter table public.system_heartbeats enable row level security;
revoke all on public.system_heartbeats from anon, authenticated;
grant select on public.system_heartbeats to authenticated;
create policy system_heartbeats_operator_read on public.system_heartbeats for select to authenticated
  using ((select private.is_operator()));

create function public.record_heartbeat(p_job text, p_ok boolean, p_error text default null, p_details jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  insert into public.system_heartbeats (job, last_run_at, last_ok_at, last_error, details)
  values (p_job, now(), case when p_ok then now() end, case when p_ok then null else left(p_error, 200) end, coalesce(p_details, '{}'::jsonb))
  on conflict (job) do update set
    last_run_at = now(),
    last_ok_at = case when p_ok then now() else public.system_heartbeats.last_ok_at end,
    last_error = case when p_ok then null else left(p_error, 200) end,
    details = coalesce(p_details, '{}'::jsonb);
end;
$$;

-- Counts of items that need a person (operator page and alert e-mail).
create function public.system_health()
returns table (check_key text, item_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.is_operator()) or (select auth.role()) = 'service_role') then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return query
  select 'payouts_failed', count(*) from public.store_payouts where status = 'failed'
  union all
  select 'payouts_stuck', count(*) from public.store_payouts where status = 'processing' and processing_started_at < now() - interval '1 hour'
  union all
  select 'payout_events_unmatched', count(*) from public.pending_payout_events where received_at < now() - interval '1 hour'
  union all
  select 'notifications_failed', count(*) from public.notification_jobs where status = 'failed'
  union all
  select 'notifications_stuck', count(*) from public.notification_jobs where status = 'sending' and updated_at < now() - interval '1 hour'
  union all
  select 'payments_review', count(*) from public.audit_events where event_type in ('payment.needs_review', 'payment.amount_mismatch') and created_at > now() - interval '7 days'
  union all
  select 'stores_blocked', count(*) from public.stores s where s.active and private.store_is_blocked(s.id);
end;
$$;

revoke all on function public.record_heartbeat(text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_heartbeat(text, boolean, text, jsonb) to service_role;
revoke all on function public.system_health() from public, anon;
grant execute on function public.system_health() to authenticated, service_role;
