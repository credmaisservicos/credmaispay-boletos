-- Coordinators add and deactivate the sellers of their own team. The seller commission is the rate the
-- admin set on the coordinator (seller_rate_bps); only the admin changes rates or moves people.
alter table public.field_agents add column seller_rate_bps integer not null default 0 check (seller_rate_bps between 0 and 3000);

create or replace function public.coordinator_save_seller(p_user_id uuid, p_full_name text, p_phone text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_coord public.field_agents;
  v_role text;
  v_existing public.field_agents;
begin
  select * into v_coord from public.field_agents where user_id = (select private.current_field_agent()) and kind = 'coordinator';
  if not found then raise exception 'coordinator required' using errcode = '42501'; end if;
  if p_full_name is null or length(trim(p_full_name)) not between 3 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  select role into v_role from public.user_memberships where user_id = p_user_id;
  select * into v_existing from public.field_agents where user_id = p_user_id;
  if found then
    -- Only sellers already in this team can be changed (name, phone, active); the rate stays.
    if v_existing.kind <> 'seller' or v_existing.coordinator_id <> v_coord.user_id then raise exception 'not in your team' using errcode = '42501'; end if;
    update public.field_agents set full_name = trim(p_full_name), phone = nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''),
      active = coalesce(p_active, true), updated_at = now() where user_id = p_user_id;
    update public.user_memberships set active = coalesce(p_active, true) where user_id = p_user_id and role = 'field_agent';
  else
    if v_role is not null then raise exception 'user has another panel' using errcode = '22023'; end if;
    insert into public.user_memberships (user_id, role, store_id, active) values (p_user_id, 'field_agent', null, true);
    insert into public.field_agents (user_id, kind, coordinator_id, full_name, phone, commission_rate_bps, active)
    values (p_user_id, 'seller', v_coord.user_id, trim(p_full_name), nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''), v_coord.seller_rate_bps, true);
  end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_agent_by_coordinator', 'user_id', p_user_id, 'active', p_active));
end; $$;
revoke all on function public.coordinator_save_seller(uuid, text, text, boolean) from public, anon;
grant execute on function public.coordinator_save_seller(uuid, text, text, boolean) to authenticated;

-- Admin version also sets the commission of the sellers a coordinator adds.
create or replace function public.set_field_seller_rate(p_coordinator_id uuid, p_rate_bps integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_rate_bps is null or p_rate_bps not between 0 and 3000 then raise exception 'invalid rate' using errcode = '22023'; end if;
  update public.field_agents set seller_rate_bps = p_rate_bps, updated_at = now() where user_id = p_coordinator_id and kind = 'coordinator';
  if not found then raise exception 'coordinator not found' using errcode = 'P0002'; end if;
end; $$;
revoke all on function public.set_field_seller_rate(uuid, integer) from public, anon;
grant execute on function public.set_field_seller_rate(uuid, integer) to authenticated;

-- Panel and summary: expose the seller rate and the team members' phone (coordinator view).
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
    'me', jsonb_build_object('name', v_me.full_name, 'kind', v_me.kind, 'rate_bps', v_me.commission_rate_bps, 'override_bps', v_me.override_rate_bps, 'seller_rate_bps', v_me.seller_rate_bps),
    'team', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.user_id, 'name', a.full_name, 'phone', a.phone, 'active', a.active, 'rate_bps', a.commission_rate_bps,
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

create or replace function public.operator_field_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.user_id, 'name', a.full_name, 'kind', a.kind, 'coordinator_id', a.coordinator_id, 'phone', a.phone, 'active', a.active,
      'rate_bps', a.commission_rate_bps, 'override_bps', a.override_rate_bps, 'seller_rate_bps', a.seller_rate_bps,
      'forms_month', (select count(*) from public.pre_applications p where p.field_agent_id = a.user_id and p.created_at >= v_month),
      'sales_month', (select count(*) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'sales_month_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and s.created_at >= v_month and s.status <> 'cancelled'),
      'pending_cents', (select coalesce(sum(amount_cents), 0) from public.field_commissions c where c.agent_id = a.user_id and c.status = 'pending'),
      'late_customers', (select count(distinct ap.customer_id) from public.installments i join public.sales s on s.id = i.sale_id and s.status = 'active'
        join public.applications ap on ap.id = s.application_id where ap.field_agent_id = a.user_id and i.status in ('issued', 'sent', 'overdue') and i.due_on < v_today)
    ) order by coalesce(a.coordinator_id, a.user_id), a.kind, a.full_name) from public.field_agents a), '[]'::jsonb);
end; $$;
