-- Wave 1 of the improvement list: approval expiry reminder, new customer request kinds, store goals,
-- partner stores list, store insights and operator insights.

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information',
  'payout.created', 'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled',
  'support.message', 'store.payout_changed', 'document.flagged', 'collection.promise_broken', 'upload.received',
  'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided',
  'announcement.new', 'task.due', 'material.new', 'approval.expiring'
]));

-- ---------------------------------------------------------------------------------------------
-- Customer app: more request kinds (due date change, cancellation, payment proof, scam report).
alter table public.customer_requests drop constraint customer_requests_kind_check;
alter table public.customer_requests add constraint customer_requests_kind_check check (kind = any (array[
  'renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe'
]));
create or replace function public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text)
returns text language plpgsql security definer set search_path = '' as $function$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid; v_name text; v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe')
    or p_message is null or length(trim(p_message)) not between 3 and 2000 then return 'invalid'; end if;
  if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  if p_sale_id is not null then
    select s.store_id into v_store from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id and c.cpf = v_cpf;
    if v_store is null then return 'invalid'; end if;
  end if;
  select full_name into v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.customer_requests (cpf, customer_name, store_id, sale_id, kind, message) values (v_cpf, v_name, v_store, p_sale_id, p_kind, trim(p_message)) returning id into v_id;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, coalesce(v_store, (select store_id from public.customers where cpf = v_cpf order by updated_at desc limit 1)), 'customer.request', '/operador/atendimentos', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return 'ok';
end; $function$;

-- ---------------------------------------------------------------------------------------------
-- Store: approvals about to expire are reminded once (called by the notifications cron).
create table public.approval_reminders (
  application_id uuid primary key references public.applications(id),
  sent_at timestamptz not null default now()
);
alter table public.approval_reminders enable row level security;
revoke all on public.approval_reminders from anon, authenticated;

create or replace function public.notify_expiring_approvals()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_count integer := 0; v_row record;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select a.id, a.store_id, a.protocol, d.valid_until
    from public.applications a
    cross join lateral (select x.valid_until from public.application_decisions x where x.application_id = a.id and x.action = 'approved' order by x.created_at desc limit 1) d
    where a.status = 'approved' and d.valid_until between v_today and v_today + 1
      and not exists (select 1 from public.approval_reminders r where r.application_id = a.id)
  loop
    insert into public.approval_reminders (application_id) values (v_row.id);
    perform private.notify_store(v_row.store_id, 'approval.expiring', '/loja/solicitacoes/' || v_row.id, v_row.id,
      jsonb_build_object('protocol', v_row.protocol, 'valid_until', v_row.valid_until));
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $$;
revoke all on function public.notify_expiring_approvals() from public, anon, authenticated;
grant execute on function public.notify_expiring_approvals() to service_role;

-- ---------------------------------------------------------------------------------------------
-- Store goals (monthly, for the store or one seller).
create table public.store_goals (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  month date not null check (month = date_trunc('month', month)::date),
  user_id uuid references auth.users(id),
  target_cents bigint not null check (target_cents between 1 and 99999999999),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index store_goals_unique on public.store_goals (store_id, month, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.store_goals enable row level security;
revoke all on public.store_goals from anon, authenticated;
grant select, insert, update, delete on public.store_goals to authenticated;
create policy store_goals_read on public.store_goals for select to authenticated using ((select private.is_operator()) or store_id = (select private.current_store_id()));
create policy store_goals_insert on public.store_goals for insert to authenticated with check (store_id = (select private.current_store_id()) and (select private.is_store_admin()) and created_by = (select auth.uid()));
create policy store_goals_update on public.store_goals for update to authenticated using (store_id = (select private.current_store_id()) and (select private.is_store_admin())) with check (store_id = (select private.current_store_id()));
create policy store_goals_delete on public.store_goals for delete to authenticated using (store_id = (select private.current_store_id()) and (select private.is_store_admin()));

-- ---------------------------------------------------------------------------------------------
-- Customer app: partner stores (public data only).
create or replace function public.public_partner_stores()
returns table (name text, city text, state text, segment text, slug text, whatsapp text)
language sql stable security definer set search_path = '' as $$
  select s.name, s.city, s.state, s.segment, s.slug, coalesce(nullif(s.whatsapp, ''), s.phone)
  from public.stores s where s.active and s.slug not like 'loja-teste-qa-%' order by s.state, s.city, s.name
$$;
revoke all on function public.public_partner_stores() from public;
grant execute on function public.public_partner_stores() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Store insights: conversion of online forms, average ticket, top products, busy hours, goals.
create or replace function public.store_insights(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_month date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'forms', (select count(*) from public.pre_applications p where p.store_id = v_store and p.created_at >= v_since),
    'forms_converted', (select count(*) from public.pre_applications p where p.store_id = v_store and p.created_at >= v_since
      and exists (select 1 from public.applications a join public.customers c on c.id = a.customer_id where a.store_id = v_store and c.cpf = p.cpf and a.submitted_at >= p.created_at)),
    'submitted', (select count(*) from public.applications a where a.store_id = v_store and a.submitted_at >= v_since),
    'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'avg_ticket_cents', (select coalesce(round(avg(s.sale_amount_cents)), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'avg_installments', (select coalesce(round(avg(s.installment_count), 1), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'top_products', coalesce((select jsonb_agg(t order by t ->> 'count' desc) from (
      select jsonb_build_object('product', coalesce(nullif(trim(lower(a.sale_description)), ''), 'sem descrição'), 'count', count(*), 'cents', sum(s.sale_amount_cents)) as t
      from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since
      group by coalesce(nullif(trim(lower(a.sale_description)), ''), 'sem descrição') order by count(*) desc limit 5) x), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from a.submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n
      from public.applications a where a.store_id = v_store and a.submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from a.submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n
      from public.applications a where a.store_id = v_store and a.submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'month_sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date >= v_month),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'target_cents', g.target_cents,
        'done_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications a on a.id = s.application_id
          where s.store_id = v_store and s.status <> 'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date >= v_month and (g.user_id is null or a.created_by = g.user_id))))
      from public.store_goals g where g.store_id = v_store and g.month = v_month), '[]'::jsonb)
  );
end; $$;
revoke all on function public.store_insights(integer) from public, anon;
grant execute on function public.store_insights(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Operator insights: funnel, approval by store, volume by hour/weekday, sales by city, agreements,
-- cancellations, online forms by store, ticket by segment, inactive stores, refusal alerts, contacts
-- to fix and first installment unpaid.
create or replace function public.operator_insights(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'funnel', jsonb_build_object(
      'forms', (select count(*) from public.pre_applications where created_at >= v_since),
      'submitted', (select count(*) from public.applications where submitted_at >= v_since),
      'approved', (select count(*) from public.applications where submitted_at >= v_since and status in ('approved', 'sale_completed')),
      'sales', (select count(*) from public.sales where created_at >= v_since and status <> 'cancelled'),
      'paid_off', (select count(*) from public.sales s where s.created_at >= v_since and s.status <> 'cancelled'
        and not exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')))),
    'by_store', coalesce((select jsonb_agg(x order by (x ->> 'submitted')::int desc) from (
      select jsonb_build_object('store', st.name, 'submitted', count(a.*), 'approved', count(a.*) filter (where a.status in ('approved', 'sale_completed')),
        'rejected', count(a.*) filter (where a.status = 'rejected'),
        'forms', (select count(*) from public.pre_applications p where p.store_id = st.id and p.created_at >= v_since)) as x
      from public.stores st left join public.applications a on a.store_id = st.id and a.submitted_at >= v_since
      where st.active and st.slug not like 'loja-teste-qa-%' group by st.id) q), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_agg(x order by (x ->> 'cents')::bigint desc) from (
      select jsonb_build_object('city', coalesce(nullif(c.city, ''), 'sem cidade') || coalesce('/' || c.state, ''), 'sales', count(*), 'cents', sum(s.sale_amount_cents)) as x
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where s.created_at >= v_since and s.status <> 'cancelled' group by c.city, c.state order by sum(s.sale_amount_cents) desc limit 15) q), '[]'::jsonb),
    'by_segment', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('segment', coalesce(st.segment, 'outros'), 'sales', count(*), 'avg_cents', round(avg(s.sale_amount_cents))) as x
      from public.sales s join public.stores st on st.id = s.store_id where s.created_at >= v_since and s.status <> 'cancelled' group by st.segment) q), '[]'::jsonb),
    'agreements', jsonb_build_object('count', (select count(*) from public.agreements where created_at >= v_since),
      'discount_cents', (select coalesce(sum(discount_cents), 0) from public.agreements where created_at >= v_since),
      'total_cents', (select coalesce(sum(total_cents), 0) from public.agreements where created_at >= v_since)),
    'cancellations', jsonb_build_object('sales', (select count(*) from public.sales where status = 'cancelled' and created_at >= v_since),
      'requests', (select count(*) from public.sale_cancellation_requests where created_at >= v_since),
      'returns', (select count(*) from public.sale_cancellation_requests where created_at >= v_since and kind = 'devolucao')),
    'inactive_stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'last', (select max(a.submitted_at) from public.applications a where a.store_id = st.id)))
      from public.stores st where st.active and st.slug not like 'loja-teste-qa-%'
        and not exists (select 1 from public.applications a where a.store_id = st.id and a.submitted_at > now() - interval '30 days')), '[]'::jsonb),
    'refusal_alerts', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', st.id, 'name', st.name, 'rejected', count(*) filter (where a.status = 'rejected'), 'decided', count(*)) as x
      from public.stores st join public.applications a on a.store_id = st.id
      where a.submitted_at >= v_since and a.status in ('approved', 'sale_completed', 'rejected') and st.slug not like 'loja-teste-qa-%'
      group by st.id having count(*) >= 5 and count(*) filter (where a.status = 'rejected')::numeric / count(*) > 0.5) q), '[]'::jsonb),
    'contacts_to_fix', (select count(*) from public.customers c where length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 10 or coalesce(c.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    'first_unpaid', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('application_id', s.application_id, 'name', c.full_name, 'store', st.name, 'due_on', i.due_on, 'cents', i.amount_cents) as x
      from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where i.installment_number = 1 and i.status not in ('paid', 'cancelled') and i.due_on < v_today and s.status = 'active' and i.agreement_id is null
      order by i.due_on limit 50) q), '[]'::jsonb)
  );
end; $$;
revoke all on function public.operator_insights(integer) from public, anon;
grant execute on function public.operator_insights(integer) to authenticated;
