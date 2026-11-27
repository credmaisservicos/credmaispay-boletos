alter table public.customer_login_origin_limits drop constraint customer_login_origin_limits_scope_check;
alter table public.customer_login_origin_limits add constraint customer_login_origin_limits_scope_check
  check (scope in ('message', 'verify', 'passkey', 'identity_capture', 'ficha', 'ficha_phone', 'ficha_visit'));

create table private.store_visit_key (
  singleton boolean primary key default true check (singleton),
  secret bytea not null default extensions.gen_random_bytes(32)
);
alter table private.store_visit_key enable row level security;
revoke all on private.store_visit_key from public, anon, authenticated, service_role;
insert into private.store_visit_key default values;

create or replace function public.public_store_visit(p_slug text, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  v_ip text := v_headers ->> 'cf-connecting-ip';
  v_origin text;
  v_source text := lower(trim(coalesce(p_source, '')));
  v_limit constant integer := 30;
begin
  if length(coalesce(v_ip, '')) not between 1 and 45 or strpos(v_ip, '/') > 0 then return; end if;
  begin
    select encode(extensions.hmac(convert_to(host(v_ip::inet), 'UTF8'), secret, 'sha256'), 'hex')
    into strict v_origin from private.store_visit_key where singleton;
  exception when invalid_text_representation then return;
  end;
  select id into v_store from public.stores where slug = lower(p_slug) and active;
  if v_store is null then return; end if;

  with stale as (
    select ctid from public.customer_login_origin_limits
    where scope = 'ficha_visit' and last_seen_at < now() - interval '48 hours'
    order by last_seen_at limit 25 for update skip locked
  )
  delete from public.customer_login_origin_limits where ctid in (select ctid from stale);

  insert into public.customer_login_origin_limits as limits (origin_hash, scope, window_started_at, request_count, last_seen_at)
  values (v_origin, 'ficha_visit', now(), 1, now())
  on conflict (origin_hash, scope) do update set
    window_started_at = case when limits.window_started_at <= now() - interval '1 hour' then now() else limits.window_started_at end,
    request_count = case when limits.window_started_at <= now() - interval '1 hour' then 1 else limits.request_count + 1 end,
    last_seen_at = now()
  where limits.window_started_at <= now() - interval '1 hour' or limits.request_count < v_limit;
  if not found then return; end if;

  if v_source not in ('', 'whatsapp', 'instagram', 'facebook', 'qr', 'cartaz', 'equipe_rua', 'site', 'google', 'vitrine', 'panfleto') then
    v_source := 'outros';
  end if;
  insert into public.store_page_visits (store_id, day, source, visits)
  values (v_store, (now() at time zone 'America/Sao_Paulo')::date, v_source, 1)
  on conflict (store_id, day, source) do update set visits = public.store_page_visits.visits + 1;
end;
$$;
