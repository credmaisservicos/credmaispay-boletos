-- "Indique e ganhe": a customer shares a partner store's ficha link with a personal code. The ficha records a
-- pending referral; the referred customer's first sale (any store) qualifies it; an operator (admin or finance)
-- grants the benefit outside the system and marks it here. Off by default; the admin turns it on.
-- Stores only see that a ficha came from a referral and the referrer's first name. Customers read their own
-- referrals only through the token-checked RPC. The referred CPF is kept only as a SHA-256 for matching.

alter table public.platform_settings
  add column referral_enabled boolean not null default false,
  add column referral_benefit_text text check (referral_benefit_text is null or length(referral_benefit_text) between 3 and 160);
grant select (referral_enabled, referral_benefit_text) on public.platform_settings to authenticated;

create table public.customer_referral_codes (
  cpf text primary key check (cpf ~ '^[0-9]{11}$'),
  code text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  created_at timestamptz not null default now()
);
alter table public.customer_referral_codes enable row level security;
revoke all on public.customer_referral_codes from anon, authenticated;
-- No policy: read and written only by the security definer functions below.

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.customer_referral_codes(code),
  referrer_cpf text not null check (referrer_cpf ~ '^[0-9]{11}$'),
  referrer_first_name text not null check (length(referrer_first_name) between 1 and 60),
  store_id uuid not null references public.stores(id),
  pre_application_id uuid not null unique references public.pre_applications(id) on delete cascade,
  referred_cpf_hash text not null check (referred_cpf_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pendente' check (status in ('pendente', 'qualificada', 'recompensada', 'cancelada')),
  sale_id uuid references public.sales(id),
  qualified_at timestamptz,
  rewarded_at timestamptz,
  rewarded_by uuid references auth.users(id),
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users(id),
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now()
);
-- One live referral per referred person (the first ficha wins).
create unique index referrals_referred_live_idx on public.referrals (referred_cpf_hash) where status <> 'cancelada';
create index referrals_status_idx on public.referrals (status, created_at desc);
create index referrals_referrer_idx on public.referrals (referrer_cpf, created_at desc);
create index referrals_store_idx on public.referrals (store_id, created_at desc);
alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;
-- The referrer CPF stays out of the column grant: stores see the first name only; operators use the RPC.
grant select (id, store_id, pre_application_id, referrer_first_name, status, created_at) on public.referrals to authenticated;
create policy referrals_read on public.referrals for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Ficha page: first name of the code's owner, only while the program is on (nothing else is exposed).
create or replace function public.public_referral_name(p_code text)
returns text language sql stable security definer set search_path = '' as $$
  select split_part(trim(coalesce(
    (select c.full_name from public.customers c where c.cpf = rc.cpf order by c.created_at desc limit 1), 'Cliente')), ' ', 1)
  from public.customer_referral_codes rc
  where rc.code = upper(p_code) and (select s.referral_enabled from public.platform_settings s where s.singleton)
$$;
revoke all on function public.public_referral_name(text) from public;
grant execute on function public.public_referral_name(text) to anon, authenticated;

-- Customer app menus: the benefit text while the program is on, null otherwise (no code is created here).
create or replace function public.public_referral_program()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(s.referral_benefit_text, 'Indique um amigo') from public.platform_settings s where s.singleton and s.referral_enabled
$$;
revoke all on function public.public_referral_program() from public;
grant execute on function public.public_referral_program() to anon, authenticated;

-- Service only: /api/ficha/[slug] calls it right after submit_pre_application. Silently ignores a code that is
-- unknown, the referrer's own CPF, a CPF that already bought on the crediário, or a CPF already referred.
create or replace function public.record_referral(p_pre_application_id uuid, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_pre public.pre_applications;
  v_referrer text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not coalesce((select referral_enabled from public.platform_settings where singleton), false) then return; end if;
  select cpf into v_referrer from public.customer_referral_codes where code = upper(coalesce(p_code, ''));
  select * into v_pre from public.pre_applications where id = p_pre_application_id;
  if v_referrer is null or v_pre.id is null or v_pre.cpf = v_referrer then return; end if;
  if exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = v_pre.cpf) then return; end if;
  insert into public.referrals (code, referrer_cpf, referrer_first_name, store_id, pre_application_id, referred_cpf_hash)
  values (upper(p_code), v_referrer,
    left(split_part(trim(coalesce((select c.full_name from public.customers c where c.cpf = v_referrer order by c.created_at desc limit 1), 'Cliente')), ' ', 1), 60),
    v_pre.store_id, v_pre.id, encode(extensions.digest(v_pre.cpf, 'sha256'), 'hex'))
  on conflict (referred_cpf_hash) where status <> 'cancelada' do nothing;
end; $$;
revoke all on function public.record_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.record_referral(uuid, text) to service_role;

-- The referred customer's first sale at any store qualifies the pending referral.
create or replace function private.qualify_referral()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cpf text;
begin
  select c.cpf into v_cpf from public.applications a join public.customers c on c.id = a.customer_id where a.id = new.application_id;
  if v_cpf is null or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = v_cpf and s.id <> new.id) then return new; end if;
  update public.referrals set status = 'qualificada', qualified_at = now(), sale_id = new.id
  where referred_cpf_hash = encode(extensions.digest(v_cpf, 'sha256'), 'hex') and status = 'pendente';
  return new;
end; $$;
revoke all on function private.qualify_referral() from public;
create trigger sales_qualify_referral after insert on public.sales for each row execute function private.qualify_referral();

-- Customer app: creates the code on first use and lists the customer's own referrals (first names only).
create or replace function public.customer_referrals(p_token text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_settings public.platform_settings;
  v_code text;
begin
  if v_cpf is null then return null; end if;
  select * into v_settings from public.platform_settings where singleton;
  if not coalesce(v_settings.referral_enabled, false) then return jsonb_build_object('enabled', false); end if;
  select code into v_code from public.customer_referral_codes where cpf = v_cpf;
  while v_code is null loop
    begin
      insert into public.customer_referral_codes (cpf, code)
      values (v_cpf, (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '' order by i)
        from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) i))
      returning code into v_code;
    exception when unique_violation then
      select code into v_code from public.customer_referral_codes where cpf = v_cpf;
    end;
  end loop;
  return jsonb_build_object(
    'enabled', true,
    'benefit', v_settings.referral_benefit_text,
    'code', v_code,
    'default_slug', (select st.slug from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf and st.active order by s.created_at desc limit 1),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('first_name', split_part(trim(p.full_name), ' ', 1), 'store', st.name,
        'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from (select * from public.referrals where referrer_cpf = v_cpf order by created_at desc limit 100) r
      join public.pre_applications p on p.id = r.pre_application_id join public.stores st on st.id = r.store_id), '[]'::jsonb));
end; $$;
revoke all on function public.customer_referrals(text) from public;
grant execute on function public.customer_referrals(text) to anon, authenticated;

-- Operator list, filtered by status and paged in the database.
create or replace function public.operator_referrals(p_status text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_page integer := greatest(coalesce(p_page, 1), 1);
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(status, total), '{}'::jsonb) from (select status, count(*) total from public.referrals group by status) c),
    'total', (select count(*) from public.referrals where p_status is null or status = p_status),
    'rows', coalesce((select jsonb_agg(row_data order by created_at desc) from (
      select r.created_at, jsonb_build_object('id', r.id, 'status', r.status, 'code', r.code, 'created_at', r.created_at,
        'qualified_at', r.qualified_at, 'rewarded_at', r.rewarded_at, 'cancelled_at', r.cancelled_at, 'note', r.note,
        'referrer_cpf', r.referrer_cpf,
        'referrer_name', coalesce((select c.full_name from public.customers c where c.cpf = r.referrer_cpf order by c.created_at desc limit 1), r.referrer_first_name),
        'referred_name', p.full_name, 'store_id', r.store_id, 'store', st.name,
        'application_id', (select s.application_id from public.sales s where s.id = r.sale_id),
        'rewarded_by', (select u.email from auth.users u where u.id = r.rewarded_by)) row_data
      from public.referrals r join public.pre_applications p on p.id = r.pre_application_id join public.stores st on st.id = r.store_id
      where p_status is null or r.status = p_status
      order by r.created_at desc limit 50 offset (v_page - 1) * 50) x), '[]'::jsonb));
end; $$;
revoke all on function public.operator_referrals(text, integer) from public, anon;
grant execute on function public.operator_referrals(text, integer) to authenticated;

-- Admin or finance marks the benefit as granted (given outside the system) or cancels; audit event per change.
create or replace function public.set_referral_status(p_id uuid, p_status text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.referrals;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_status not in ('recompensada', 'cancelada') or length(coalesce(p_note, '')) > 300 then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into v_row from public.referrals where id = p_id for update;
  if not found then raise exception 'referral not found' using errcode = 'P0002'; end if;
  if (p_status = 'recompensada' and v_row.status <> 'qualificada') or (p_status = 'cancelada' and v_row.status = 'cancelada') then
    raise exception 'invalid transition' using errcode = '22023';
  end if;
  update public.referrals set status = p_status, note = coalesce(nullif(trim(p_note), ''), note),
    rewarded_at = case when p_status = 'recompensada' then now() else rewarded_at end,
    rewarded_by = case when p_status = 'recompensada' then (select auth.uid()) else rewarded_by end,
    cancelled_at = case when p_status = 'cancelada' then now() else cancelled_at end,
    cancelled_by = case when p_status = 'cancelada' then (select auth.uid()) else cancelled_by end
  where id = p_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_row.store_id, (select auth.uid()), case when p_status = 'recompensada' then 'referral.rewarded' else 'referral.cancelled' end,
    jsonb_build_object('referral_id', p_id, 'previous_status', v_row.status, 'note', nullif(trim(p_note), '')));
end; $$;
revoke all on function public.set_referral_status(uuid, text, text) from public, anon;
grant execute on function public.set_referral_status(uuid, text, text) to authenticated;

-- Admin turns the program on/off and sets the benefit text shown to customers.
create or replace function public.set_referral_settings(p_enabled boolean, p_benefit text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_benefit text := nullif(trim(coalesce(p_benefit, '')), '');
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_enabled is null or (v_benefit is not null and length(v_benefit) not between 3 and 160) or (p_enabled and v_benefit is null) then
    raise exception 'invalid referral settings' using errcode = '22023';
  end if;
  update public.platform_settings set referral_enabled = p_enabled, referral_benefit_text = v_benefit,
    updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('referral_enabled', p_enabled, 'referral_benefit_text', v_benefit));
end; $$;
revoke all on function public.set_referral_settings(boolean, text) from public, anon;
grant execute on function public.set_referral_settings(boolean, text) to authenticated;
