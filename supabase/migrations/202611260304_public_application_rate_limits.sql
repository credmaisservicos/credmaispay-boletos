alter table public.customer_login_origin_limits drop constraint if exists customer_login_origin_limits_scope_check;
alter table public.customer_login_origin_limits add constraint customer_login_origin_limits_scope_check
  check (scope in ('message', 'verify', 'passkey', 'identity_capture', 'ficha', 'ficha_phone'));

create or replace function public.consume_customer_login_origin(p_origin_hash text, p_scope text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_window interval;
  v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_origin_hash, '') !~ '^[0-9a-f]{64}$'
    or coalesce(p_scope, '') not in ('message', 'verify', 'passkey', 'identity_capture', 'ficha', 'ficha_phone') then return 'invalid'; end if;
  v_limit := case p_scope when 'message' then 20 when 'verify' then 60 when 'identity_capture' then 10 when 'ficha' then 40 when 'ficha_phone' then 3 else 30 end;
  v_window := case p_scope when 'passkey' then interval '5 minutes' when 'ficha_phone' then interval '24 hours' else interval '1 hour' end;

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
