-- Respect per-agent proposal visibility and bound public selfie uploads before reading the body.
alter table public.customer_login_origin_limits drop constraint if exists customer_login_origin_limits_scope_check;
alter table public.customer_login_origin_limits add constraint customer_login_origin_limits_scope_check
  check (scope in ('message', 'verify', 'passkey', 'identity_capture'));

create or replace function public.consume_customer_login_origin(p_origin_hash text, p_scope text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_window interval;
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_origin_hash, '') !~ '^[0-9a-f]{64}$'
    or coalesce(p_scope, '') not in ('message', 'verify', 'passkey', 'identity_capture') then return 'invalid'; end if;
  v_limit := case p_scope when 'message' then 20 when 'verify' then 60 when 'identity_capture' then 10 else 30 end;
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

create or replace function public.create_identity_capture(p_application_id uuid, p_token_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_expires timestamptz := now() + interval '30 minutes';
  v_store uuid := (select private.current_store_id());
begin
  select * into v_app from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('credit'))
    or (v_store is not null and v_store = v_app.store_id and (select private.store_can('vender'))
      and (select private.can_see_application(p_application_id)))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  if v_app.status not in ('submitted', 'in_review', 'needs_information') then raise exception 'application not open' using errcode = '55000'; end if;
  if not exists (select 1 from public.application_documents where application_id = p_application_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')) then
    raise exception 'identity document missing' using errcode = '55000';
  end if;
  update public.application_identity_checks set status = 'expired', finished_at = now()
  where application_id = p_application_id and status in ('pending', 'processing');
  insert into public.application_identity_checks (application_id, store_id, provider, status, token_hash, expires_at, created_by)
  values (p_application_id, v_app.store_id, 'vision-local', 'pending', p_token_hash, v_expires, (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_app.store_id, p_application_id, (select auth.uid()), 'identity.capture_created', jsonb_build_object('expires_at', v_expires));
  return v_expires;
end; $$;
revoke all on function public.create_identity_capture(uuid, text) from public, anon;
grant execute on function public.create_identity_capture(uuid, text) to authenticated;
