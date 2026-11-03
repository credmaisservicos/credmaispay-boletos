-- Street team: coordinators and sellers who bring customers to partner stores.
-- A field agent logs in on the store host (/rua), fills the credit form for the customer at any active
-- partner store, and earns a commission on each completed sale. The coordinator also earns an override
-- on the sales of the team and sees the team's forms, sales and late customers. Credit analysis is
-- unchanged: the store turns the form into an application and the operator team decides.

-- 1. Role and agents --------------------------------------------------------------------------------
alter table public.user_memberships drop constraint user_memberships_role_check;
alter table public.user_memberships add constraint user_memberships_role_check
  check (role in ('operator', 'store_admin', 'store_staff', 'field_agent'));
alter table public.user_memberships drop constraint membership_role_store_pair;
alter table public.user_memberships add constraint membership_role_store_pair check (
  (role in ('operator', 'field_agent') and store_id is null)
  or (role in ('store_admin', 'store_staff') and store_id is not null)
);

create table public.field_agents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null check (kind in ('coordinator', 'seller')),
  coordinator_id uuid references public.field_agents(user_id),
  full_name text not null check (length(trim(full_name)) between 3 and 120),
  phone text check (phone is null or phone ~ '^[0-9]{10,11}$'),
  commission_rate_bps integer not null default 0 check (commission_rate_bps between 0 and 3000),
  override_rate_bps integer not null default 0 check (override_rate_bps between 0 and 3000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint field_agents_team check (
    (kind = 'coordinator' and coordinator_id is null)
    or (kind = 'seller' and coordinator_id is not null and coordinator_id <> user_id)
  ),
  constraint field_agents_override_coordinator check (kind = 'coordinator' or override_rate_bps = 0)
);
create index field_agents_coordinator_idx on public.field_agents (coordinator_id);

-- The active field agent of the session (null otherwise).
create or replace function private.current_field_agent()
returns uuid language sql stable security definer set search_path = '' as $$
  select a.user_id from public.field_agents a
  join public.user_memberships m on m.user_id = a.user_id and m.role = 'field_agent' and m.active
  where a.user_id = (select auth.uid()) and a.active and (select private.mfa_satisfied())
$$;
revoke all on function private.current_field_agent() from public;
grant execute on function private.current_field_agent() to authenticated;

-- True when the session is the agent or the agent's coordinator.
create or replace function private.field_can_see(p_agent uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_agent is not null and (select private.current_field_agent()) is not null and (
    p_agent = (select auth.uid())
    or exists (select 1 from public.field_agents a where a.user_id = p_agent and a.coordinator_id = (select auth.uid()))
  )
$$;
revoke all on function private.field_can_see(uuid) from public;
grant execute on function private.field_can_see(uuid) to authenticated;

alter table public.field_agents enable row level security;
revoke all on public.field_agents from anon, authenticated;
grant select on public.field_agents to authenticated;
create policy field_agents_read on public.field_agents for select to authenticated
  using ((select private.is_operator()) or (select private.field_can_see(user_id)));

-- 2. Attribution: form -> application -> sale -----------------------------------------------------
alter table public.pre_applications add column field_agent_id uuid references public.field_agents(user_id);
create index pre_applications_field_agent_idx on public.pre_applications (field_agent_id, created_at desc) where field_agent_id is not null;
alter table public.applications add column field_agent_id uuid references public.field_agents(user_id);
create index applications_field_agent_idx on public.applications (field_agent_id) where field_agent_id is not null;

-- A new application at a store is credited to the agent who sent a form for the same CPF to that store
-- in the last 30 days (the latest one). The store keeps its normal flow.
create or replace function private.applications_set_field_agent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.field_agent_id is null then
    select p.field_agent_id into new.field_agent_id
    from public.pre_applications p
    join public.customers c on c.id = new.customer_id
    where p.store_id = new.store_id and p.cpf = c.cpf and p.field_agent_id is not null
      and p.status <> 'discarded' and p.created_at > now() - interval '30 days'
    order by p.created_at desc limit 1;
  end if;
  return new;
end; $$;
create trigger applications_set_field_agent before insert on public.applications
  for each row execute function private.applications_set_field_agent();

-- 3. Commissions ------------------------------------------------------------------------------------
create table public.field_commissions (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  agent_id uuid not null references public.field_agents(user_id),
  kind text not null check (kind in ('sale', 'override')),
  base_cents bigint not null check (base_cents >= 0),
  rate_bps integer not null check (rate_bps between 0 and 3000),
  amount_cents bigint not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  paid_by uuid references auth.users(id),
  unique (sale_id, agent_id, kind)
);
create index field_commissions_agent_idx on public.field_commissions (agent_id, status, created_at desc);
alter table public.field_commissions enable row level security;
revoke all on public.field_commissions from anon, authenticated;
grant select on public.field_commissions to authenticated;
create policy field_commissions_read on public.field_commissions for select to authenticated
  using ((select private.is_operator()) or (select private.field_can_see(agent_id)));

-- On a completed sale: the seller's commission on the sale amount and the coordinator's override.
-- Rates are copied at sale time; a later rate change does not touch earlier sales.
create or replace function private.sales_field_commission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_agent public.field_agents; v_coord public.field_agents;
begin
  select a.* into v_agent from public.applications ap join public.field_agents a on a.user_id = ap.field_agent_id
  where ap.id = new.application_id;
  if not found then return new; end if;
  if v_agent.commission_rate_bps > 0 then
    insert into public.field_commissions (sale_id, agent_id, kind, base_cents, rate_bps, amount_cents)
    values (new.id, v_agent.user_id, 'sale', new.sale_amount_cents, v_agent.commission_rate_bps,
      round(new.sale_amount_cents::numeric * v_agent.commission_rate_bps / 10000)::bigint)
    on conflict do nothing;
  end if;
  if v_agent.coordinator_id is not null then
    select * into v_coord from public.field_agents where user_id = v_agent.coordinator_id;
    if found and v_coord.override_rate_bps > 0 then
      insert into public.field_commissions (sale_id, agent_id, kind, base_cents, rate_bps, amount_cents)
      values (new.id, v_coord.user_id, 'override', new.sale_amount_cents, v_coord.override_rate_bps,
        round(new.sale_amount_cents::numeric * v_coord.override_rate_bps / 10000)::bigint)
      on conflict do nothing;
    end if;
  end if;
  return new;
end; $$;
create trigger sales_field_commission after insert on public.sales
  for each row execute function private.sales_field_commission();

-- A cancelled sale cancels the commissions not yet paid.
create or replace function private.sales_cancel_field_commission()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.field_commissions set status = 'cancelled' where sale_id = new.id and status = 'pending';
  return new;
end; $$;
create trigger sales_cancel_field_commission after update of status on public.sales
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function private.sales_cancel_field_commission();

-- 4. Forms sent by an agent -------------------------------------------------------------------------
-- The public form and the agent form share the same body; the agent version runs as the agent session.
create or replace function private.insert_pre_application(p_slug text, p_data jsonb, p_token_hash text, p_agent uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store public.stores;
  v_cpf text := regexp_replace(coalesce(p_data ->> 'cpf', ''), '\D', '', 'g');
  v_session uuid;
  v_id uuid;
begin
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.pre_applications where cpf = v_cpf and store_id = v_store.id and created_at > now() - interval '1 day') >= 3
    or (select count(*) from public.pre_applications where store_id = v_store.id and created_at > now() - interval '1 hour') >= 40
    or (p_agent is not null and (select count(*) from public.pre_applications where field_agent_id = p_agent and created_at > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('error', 'too_many');
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  insert into public.upload_sessions (store_id, token_hash, created_by, expires_at)
  values (v_store.id, p_token_hash, p_agent, now() + interval '3 days') returning id into v_session;
  insert into public.pre_applications (store_id, upload_session_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
    address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, product, amount_cents, consent_at,
    field_agent_id, source)
  values (v_store.id, v_session, left(trim(p_data ->> 'full_name'), 180), v_cpf, nullif(p_data ->> 'birth_date', '')::date,
    left(regexp_replace(coalesce(p_data ->> 'phone', ''), '\D', '', 'g'), 20), nullif(left(trim(p_data ->> 'email'), 254), ''),
    nullif(left(regexp_replace(coalesce(p_data ->> 'postal_code', ''), '\D', '', 'g'), 12), ''), nullif(left(trim(p_data ->> 'address_line'), 180), ''),
    nullif(left(trim(p_data ->> 'address_number'), 30), ''), nullif(left(trim(p_data ->> 'address_complement'), 100), ''),
    nullif(left(trim(p_data ->> 'neighborhood'), 100), ''), nullif(left(trim(p_data ->> 'city'), 100), ''), nullif(upper(trim(p_data ->> 'state')), ''),
    nullif(left(trim(p_data ->> 'occupation'), 120), ''), nullif(p_data ->> 'monthly_income_cents', '')::bigint,
    nullif(left(trim(p_data ->> 'product'), 200), ''), nullif(p_data ->> 'amount_cents', '')::bigint, now(),
    p_agent, case when p_agent is null then null else 'equipe_rua' end)
  returning id into v_id;
  perform private.notify_store(v_store.id, 'pre_application.received', '/loja/fichas', null,
    jsonb_build_object('name', split_part(trim(p_data ->> 'full_name'), ' ', 1)));
  return jsonb_build_object('id', v_id, 'store_name', v_store.name);
end; $$;
revoke all on function private.insert_pre_application(text, jsonb, text, uuid) from public;

create or replace function public.submit_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return private.insert_pre_application(p_slug, p_data, p_token_hash, null);
end; $$;
revoke all on function public.submit_pre_application(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_pre_application(text, jsonb, text) to service_role;

create or replace function public.submit_field_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_agent uuid := (select private.current_field_agent());
begin
  if v_agent is null then raise exception 'field agent required' using errcode = '42501'; end if;
  if coalesce((p_data ->> 'consent')::boolean, false) is not true then raise exception 'consent required' using errcode = '22023'; end if;
  return private.insert_pre_application(p_slug, p_data, p_token_hash, v_agent);
end; $$;
revoke all on function public.submit_field_pre_application(text, jsonb, text) from public, anon;
grant execute on function public.submit_field_pre_application(text, jsonb, text) to authenticated;

-- Partner stores an agent can send forms to (active stores, public data only).
create or replace function public.field_store_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private.current_field_agent()) is null then raise exception 'field agent required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'state', s.state) order by s.name)
    from public.stores s where s.active and s.slug is not null), '[]'::jsonb);
end; $$;
revoke all on function public.field_store_list() from public, anon;
grant execute on function public.field_store_list() to authenticated;

-- 5. Agent panel ------------------------------------------------------------------------------------
-- Everything the agent (or coordinator, for the whole team) sees: forms and their stage, commissions and
-- late customers. No documents, no CPF, no income.
create or replace function public.field_panel()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.field_agents;
  v_team uuid[];
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into v_me from public.field_agents where user_id = (select private.current_field_agent());
  if not found then raise exception 'field agent required' using errcode = '42501'; end if;
  v_team := array(select v_me.user_id union select user_id from public.field_agents where coordinator_id = v_me.user_id);
  return jsonb_build_object(
    'me', jsonb_build_object('name', v_me.full_name, 'kind', v_me.kind, 'rate_bps', v_me.commission_rate_bps, 'override_bps', v_me.override_rate_bps),
    'team', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.user_id, 'name', a.full_name, 'active', a.active, 'rate_bps', a.commission_rate_bps,
        'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month),
        'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
        'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled')
      ) order by a.full_name) from public.field_agents a where a.coordinator_id = v_me.user_id), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(f order by f ->> 'created_at' desc) from (
      select jsonb_build_object(
        'id', p.id, 'created_at', p.created_at, 'name', p.full_name, 'store', st.name, 'agent', a.full_name,
        'amount_cents', p.amount_cents, 'pre_status', p.status,
        'application_status', ap.status, 'sale_cents', sa.sale_amount_cents, 'sale_status', sa.status) as f
      from public.pre_applications p
      join public.stores st on st.id = p.store_id
      join public.field_agents a on a.user_id = p.field_agent_id
      left join lateral (
        select x.id, x.status from public.applications x join public.customers c on c.id = x.customer_id
        where x.field_agent_id = p.field_agent_id and x.store_id = p.store_id and c.cpf = p.cpf and x.created_at >= p.created_at
        order by x.created_at limit 1) ap on true
      left join public.sales sa on sa.application_id = ap.id
      where p.field_agent_id = any(v_team)
      order by p.created_at desc limit 100) q), '[]'::jsonb),
    'commission', jsonb_build_object(
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'pending'),
      'month_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status <> 'cancelled' and created_at >= v_month),
      'paid_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions where agent_id = v_me.user_id and status = 'paid')),
    'late', coalesce((select jsonb_agg(l order by (l ->> 'days')::int desc) from (
      select jsonb_build_object('customer', c.full_name, 'phone', c.phone, 'store', st.name, 'agent', a.full_name,
        'days', v_today - min(i.due_on), 'count', count(*), 'amount_cents', sum(i.amount_cents)) as l
      from public.installments i
      join public.sales s on s.id = i.sale_id and s.status = 'active'
      join public.applications ap on ap.id = s.application_id and ap.field_agent_id = any(v_team)
      join public.customers c on c.id = ap.customer_id
      join public.stores st on st.id = s.store_id
      join public.field_agents a on a.user_id = ap.field_agent_id
      where i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today
      group by c.id, c.full_name, c.phone, st.name, a.full_name
      limit 200) q), '[]'::jsonb)
  );
end; $$;
revoke all on function public.field_panel() from public, anon;
grant execute on function public.field_panel() to authenticated;

-- 6. Operator side ----------------------------------------------------------------------------------
-- Admin creates or changes an agent. The membership becomes field_agent; a user with another panel is refused.
create or replace function public.set_field_agent(p_user_id uuid, p_kind text, p_coordinator_id uuid, p_full_name text,
  p_phone text, p_rate_bps integer, p_override_bps integer, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  select role into v_role from public.user_memberships where user_id = p_user_id;
  if v_role is not null and v_role <> 'field_agent' then raise exception 'user has another panel' using errcode = '22023'; end if;
  if p_kind = 'seller' and not exists (select 1 from public.field_agents where user_id = p_coordinator_id and kind = 'coordinator') then
    raise exception 'coordinator not found' using errcode = '22023';
  end if;
  if p_kind = 'coordinator' and exists (select 1 from public.field_agents where user_id = p_user_id and kind = 'seller')
    or p_kind = 'seller' and exists (select 1 from public.field_agents where coordinator_id = p_user_id) then
    raise exception 'team change not allowed' using errcode = '22023';
  end if;
  insert into public.user_memberships (user_id, role, store_id, active) values (p_user_id, 'field_agent', null, coalesce(p_active, true))
  on conflict (user_id) do update set active = excluded.active;
  insert into public.field_agents (user_id, kind, coordinator_id, full_name, phone, commission_rate_bps, override_rate_bps, active)
  values (p_user_id, p_kind, case when p_kind = 'seller' then p_coordinator_id end, trim(p_full_name), nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''),
    p_rate_bps, case when p_kind = 'coordinator' then p_override_bps else 0 end, coalesce(p_active, true))
  on conflict (user_id) do update set kind = excluded.kind, coordinator_id = excluded.coordinator_id, full_name = excluded.full_name,
    phone = excluded.phone, commission_rate_bps = excluded.commission_rate_bps, override_rate_bps = excluded.override_rate_bps,
    active = excluded.active, updated_at = now();
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_agent', 'user_id', p_user_id, 'kind', p_kind,
    'rate_bps', p_rate_bps, 'override_bps', p_override_bps, 'active', p_active));
end; $$;
revoke all on function public.set_field_agent(uuid, text, uuid, text, text, integer, integer, boolean) from public, anon;
grant execute on function public.set_field_agent(uuid, text, uuid, text, text, integer, integer, boolean) to authenticated;

-- Finance marks the pending commissions of an agent as paid (all of them up to now).
create or replace function public.pay_field_commissions(p_agent_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_total bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  with paid as (
    update public.field_commissions set status = 'paid', paid_at = now(), paid_by = (select auth.uid())
    where agent_id = p_agent_id and status = 'pending' returning amount_cents)
  select count(*), coalesce(sum(amount_cents), 0) into v_count, v_total from paid;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_commission_paid', 'agent_id', p_agent_id, 'count', v_count, 'total_cents', v_total));
  return jsonb_build_object('count', v_count, 'total_cents', v_total);
end; $$;
revoke all on function public.pay_field_commissions(uuid) from public, anon;
grant execute on function public.pay_field_commissions(uuid) to authenticated;

-- Month numbers per agent for the operator page.
create or replace function public.operator_field_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.user_id, 'name', a.full_name, 'kind', a.kind, 'coordinator_id', a.coordinator_id, 'phone', a.phone, 'active', a.active,
      'rate_bps', a.commission_rate_bps, 'override_bps', a.override_rate_bps,
      'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month),
      'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions c where c.agent_id = a.user_id and c.status = 'pending'),
      'late_customers', (select count(distinct ap.customer_id) from public.installments i join public.sales s on s.id = i.sale_id and s.status = 'active'
        join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today)
    ) order by coalesce(a.coordinator_id, a.user_id), a.kind, a.full_name) from public.field_agents a), '[]'::jsonb);
end; $$;
revoke all on function public.operator_field_summary() from public, anon;
grant execute on function public.operator_field_summary() to authenticated;
