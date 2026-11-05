-- Bounded, pseudonymous request budgets for public customer login and passkey endpoints.
create table public.customer_login_origin_limits (
  origin_hash text not null check (origin_hash ~ '^[0-9a-f]{64}$'),
  scope text not null check (scope in ('message', 'verify', 'passkey')),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count between 1 and 61),
  last_seen_at timestamptz not null default now(),
  primary key (origin_hash, scope)
);
create index customer_login_origin_limits_cleanup_idx on public.customer_login_origin_limits (last_seen_at);
alter table public.customer_login_origin_limits enable row level security;
revoke all on public.customer_login_origin_limits from public, anon, authenticated;

create or replace function public.consume_customer_login_origin(p_origin_hash text, p_scope text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_window interval;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_origin_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_scope, '') not in ('message', 'verify', 'passkey') then return 'invalid'; end if;
  v_limit := case p_scope when 'message' then 20 when 'verify' then 60 else 30 end;
  v_window := case when p_scope = 'passkey' then interval '5 minutes' else interval '1 hour' end;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer-origin:' || p_scope || ':' || p_origin_hash, 0));
  with stale as (
    select ctid from public.customer_login_origin_limits
    where last_seen_at < now() - interval '48 hours'
    order by last_seen_at limit 50
  )
  delete from public.customer_login_origin_limits where ctid in (select ctid from stale);

  insert into public.customer_login_origin_limits (origin_hash, scope, window_started_at, request_count, last_seen_at)
  values (p_origin_hash, p_scope, now(), 1, now())
  on conflict (origin_hash, scope) do update set
    window_started_at = case when public.customer_login_origin_limits.window_started_at + v_window <= now() then now() else public.customer_login_origin_limits.window_started_at end,
    request_count = case when public.customer_login_origin_limits.window_started_at + v_window <= now() then 1 else least(public.customer_login_origin_limits.request_count + 1, v_limit + 1) end,
    last_seen_at = now()
  returning request_count into v_count;
  if v_count > v_limit then return 'too_many'; end if;
  return 'ok';
end $$;
revoke all on function public.consume_customer_login_origin(text, text) from public, anon, authenticated;
grant execute on function public.consume_customer_login_origin(text, text) to service_role;

-- Track active challenges by origin, with an index that keeps expiry cleanup bounded.
create index webauthn_challenges_expiry_idx on public.webauthn_challenges (expires_at);
