-- Public signup establishes a store relationship before there is a credit file or sale.
create table public.customer_registrations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  full_name text not null check (length(trim(full_name)) between 2 and 180),
  email text not null,
  phone text not null check (phone ~ '^[0-9]{10,11}$'),
  cnpj text check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  created_at timestamptz not null default now(),
  unique (store_id, email)
);
create index customer_registrations_store_idx on public.customer_registrations (store_id, created_at desc, id);
create index customer_registrations_email_idx on public.customer_registrations (email, created_at desc);
alter table public.customer_registrations enable row level security;
revoke all on public.customer_registrations from public, anon, authenticated, service_role;
grant select on public.customer_registrations to authenticated;
create policy customer_registration_store_read on public.customer_registrations for select to authenticated using (
  store_id = (select private.current_store_id()) and (select private.store_can('clientes_ler')) and (select private.store_sees_all())
);

create table private.customer_registration_challenges (
  id uuid primary key,
  store_id uuid references public.stores(id),
  email text not null,
  full_name text,
  phone text,
  cnpj text,
  code_hash text,
  attempts smallint not null default 0,
  registration_id uuid references public.customer_registrations(id) on delete cascade,
  session_hash text unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index customer_registration_challenges_email_idx on private.customer_registration_challenges(email, created_at desc);
create index customer_registration_challenges_expiry_idx on private.customer_registration_challenges(expires_at);
alter table private.customer_registration_challenges enable row level security;
revoke all on private.customer_registration_challenges from public, anon, authenticated, service_role;

create function public.start_customer_registration(p_id uuid, p_slug text, p_email text, p_full_name text, p_phone text, p_cnpj text, p_code_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_registration uuid;
begin
  if p_email is null or length(p_email) > 254 or p_email !~ '^[^[:space:],;@<>]+@[^[:space:],;@<>]+\.[^[:space:],;@<>]+$'
    or p_email <> lower(trim(p_email)) or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  if p_full_name is not null and (p_slug is null or length(trim(p_full_name)) not between 2 and 180
    or p_phone is null or p_phone !~ '^[0-9]{10,11}$' or (p_cnpj is not null and p_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$')) then return 'invalid'; end if;

  delete from private.customer_registration_challenges c where c.id in (
    select expired.id from private.customer_registration_challenges expired
    where expired.expires_at < now() - interval '1 hour'
    order by expired.expires_at limit 100 for update skip locked
  );
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer-registration:' || p_email, 0));
  if (select count(*) from private.customer_registration_challenges c where c.email = p_email and c.created_at > now() - interval '1 hour') >= 5 then
    return 'too_many';
  end if;

  select r.id into v_registration from public.customer_registrations r
    join public.stores s on s.id = r.store_id and s.active
    where r.email = p_email and (p_slug is null or s.slug = p_slug)
    order by r.created_at desc, r.id limit 1;
  if p_slug is not null then
    select s.id into v_store from public.stores s where s.slug = p_slug and s.active;
    if v_store is null or (p_full_name is not null and private.store_is_blocked(v_store)) then return 'invalid_store'; end if;
  end if;
  insert into private.customer_registration_challenges (id, store_id, email, full_name, phone, cnpj, code_hash, registration_id)
  values (p_id, v_store, p_email, case when v_registration is null then p_full_name end,
    case when v_registration is null then p_phone end, case when v_registration is null then p_cnpj end,
    case when v_registration is not null or p_full_name is not null then p_code_hash end, v_registration);
  return case when v_registration is not null or p_full_name is not null then 'send' else 'ignored' end;
end $$;

create function public.confirm_customer_registration(p_id uuid, p_code_hash text, p_session_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_challenge private.customer_registration_challenges; v_registration uuid; v_store uuid;
begin
  select * into v_challenge from private.customer_registration_challenges where id = p_id for update;
  if not found or v_challenge.expires_at <= now() or v_challenge.session_hash is not null then return 'expired'; end if;
  if v_challenge.attempts >= 5 then return 'locked'; end if;
  if v_challenge.code_hash is null or v_challenge.code_hash is distinct from p_code_hash then
    update private.customer_registration_challenges set attempts = attempts + 1 where id = p_id;
    return 'wrong_code';
  end if;
  if p_session_hash is null or p_session_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  v_registration := v_challenge.registration_id;
  if v_registration is null then
    select id into v_store from public.stores where id = v_challenge.store_id and active for share;
    if v_store is null or private.store_is_blocked(v_store) then return 'invalid_store'; end if;
    insert into public.customer_registrations (store_id, email, full_name, phone, cnpj)
      values (v_store, v_challenge.email, v_challenge.full_name, v_challenge.phone, v_challenge.cnpj)
      on conflict (store_id, email) do nothing returning id into v_registration;
    if v_registration is null then
      select id into v_registration from public.customer_registrations where store_id = v_store and email = v_challenge.email;
    end if;
  end if;
  update private.customer_registration_challenges set registration_id = v_registration, session_hash = p_session_hash,
    code_hash = null, full_name = null, phone = null, cnpj = null, expires_at = now() + interval '30 days' where id = p_id;
  return 'ok';
end $$;

create function public.customer_registration_session(p_session_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', r.full_name, 'store', s.name, 'slug', s.slug, 'active', s.active,
    'today', (now() at time zone 'America/Sao_Paulo')::date)
  from private.customer_registration_challenges c
    join public.customer_registrations r on r.id = c.registration_id
    join public.stores s on s.id = r.store_id
  where c.session_hash = p_session_hash and c.expires_at > now()
$$;

create function public.end_customer_registration(p_session_hash text)
returns void language sql security definer set search_path = '' as $$
  update private.customer_registration_challenges set session_hash = null, expires_at = now() where session_hash = p_session_hash
$$;

revoke all on function public.start_customer_registration(uuid,text,text,text,text,text,text),
  public.confirm_customer_registration(uuid,text,text), public.customer_registration_session(text), public.end_customer_registration(text)
  from public, anon, authenticated;
grant execute on function public.start_customer_registration(uuid,text,text,text,text,text,text),
  public.confirm_customer_registration(uuid,text,text), public.customer_registration_session(text), public.end_customer_registration(text)
  to service_role;
