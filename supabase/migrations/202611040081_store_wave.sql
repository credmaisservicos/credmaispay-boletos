-- Store panel wave: totals and counts computed in the database. The API returns at most 1000 rows per
-- request, so the overview charts, the "today" tiles, the approval stats, the late sales notice, the
-- form filling time and the payout totals per customer were silently wrong for large stores.
-- Every function here is read-only and SECURITY INVOKER: the caller's row-level security applies
-- (own store only; staff limited to their own applications when the store enables it; payouts only
-- for the "financeiro" profile). Nothing here scores, refuses or blocks a customer.

-- 1. Overview: sales and payouts per month (last 6 months), today's tiles, late sales, analysis stats
-- and customers waiting in the store right now.
create function public.store_home_summary(p_store_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with b as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '5 months') at time zone 'America/Sao_Paulo' as month_from,
           ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo' as today_from,
           ((now() at time zone 'America/Sao_Paulo')::date - 90)::timestamp at time zone 'America/Sao_Paulo' as since90
  )
  select jsonb_build_object(
    'sold_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'cents', m.cents) order by m.month), '[]'::jsonb)
      from (select to_char(s.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as month, sum(s.sale_amount_cents)::bigint as cents
            from public.sales s, b where s.store_id = p_store_id and s.status <> 'cancelled' and s.created_at >= b.month_from group by 1) m),
    'paid_by_month', (select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'cents', m.cents) order by m.month), '[]'::jsonb)
      from (select to_char(p.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as month, sum(p.amount_cents)::bigint as cents
            from public.store_payouts p, b where p.store_id = p_store_id and p.status <> 'cancelled' and p.created_at >= b.month_from group by 1) m),
    'today_sales', (select jsonb_build_object('count', count(*), 'cents', coalesce(sum(s.sale_amount_cents), 0))
      from public.sales s, b where s.store_id = p_store_id and s.status <> 'cancelled' and s.created_at >= b.today_from),
    'today_payouts', (select jsonb_build_object('count', count(*), 'cents', coalesce(sum(p.amount_cents), 0))
      from public.store_payouts p, b where p.store_id = p_store_id and p.status <> 'cancelled' and p.created_at >= b.today_from),
    'late_sales', (select count(distinct i.sale_id)
      from public.installments i, b where i.store_id = p_store_id and i.status not in ('paid', 'cancelled') and i.due_on < b.today),
    'decisions_final', (select count(*) from public.application_decisions d, b
      where d.store_id = p_store_id and d.created_at >= b.since90 and d.action <> 'needs_information'),
    'decisions_approved', (select count(*) from public.application_decisions d, b
      where d.store_id = p_store_id and d.created_at >= b.since90 and d.action = 'approved'),
    -- From sending to the first answer of the analysis, applications created in the last 90 days.
    'avg_wait_minutes', (select round(avg(extract(epoch from (f.first_at - coalesce(a.submitted_at, a.created_at))) / 60))::integer
      from public.applications a
      cross join b
      cross join lateral (select min(d.created_at) as first_at from public.application_decisions d where d.application_id = a.id) f
      where a.store_id = p_store_id and a.created_at >= b.since90 and f.first_at >= coalesce(a.submitted_at, a.created_at)),
    'waiting_now', (select count(*) from public.applications a
      where a.store_id = p_store_id and a.customer_waiting and a.status in ('submitted', 'in_review'))
  ) from b;
$$;

-- 2. Reports: form filling time at the counter (draft created -> sent), last 90 days. Over 24 h means a
-- draft resumed another day (or a resubmission) and is left out so it does not skew the average.
create function public.store_fill_time(p_store_id uuid)
returns table (avg_minutes integer, form_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select round(avg(x.minutes))::integer, count(*)::bigint
  from (select extract(epoch from (a.submitted_at - a.created_at)) / 60 as minutes
        from public.applications a
        where a.store_id = p_store_id and a.submitted_at is not null
          and a.created_at >= ((now() at time zone 'America/Sao_Paulo')::date - 90)::timestamp at time zone 'America/Sao_Paulo') x
  where x.minutes between 0 and 1440;
$$;

-- 3. Menu badge "Solicitações": requests waiting for the store (information asked, or approval still valid).
-- Validity = the latest approval's valid_until, the same rule as loadApprovalValidity in the app.
create function public.store_pending_actions(p_store_id uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer
  from public.applications a
  where a.store_id = p_store_id
    and (a.status = 'needs_information'
      or (a.status = 'approved' and (select d.valid_until from public.application_decisions d
            where d.application_id = a.id and d.action = 'approved' order by d.created_at desc limit 1)
          >= (now() at time zone 'America/Sao_Paulo')::date));
$$;

-- 4. Payouts: totals per customer (top 10) and the total of the whole filter, same filters as the list
-- (days in Brazil time). p_sale_ids narrows to the sales found by the customer/protocol search.
create function public.store_payout_by_customer(
  p_store_id uuid,
  p_statuses text[] default null,
  p_source text default null,
  p_from date default null,
  p_to date default null,
  p_sale_ids uuid[] default null
)
returns table (customer_name text, application_id uuid, amount_cents bigint, payout_count bigint, filter_cents bigint, filter_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with filtered as (
    select p.amount_cents, a.customer_id, a.id as application_id
    from public.store_payouts p
    join public.sales s on s.id = p.sale_id
    join public.applications a on a.id = s.application_id
    where p.store_id = p_store_id
      and (p_statuses is null or p.status = any (p_statuses))
      and (p_source is null or p.source = p_source)
      and (p_from is null or p.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
      and (p_to is null or p.created_at < (p_to + 1)::timestamp at time zone 'America/Sao_Paulo')
      and (p_sale_ids is null or p.sale_id = any (p_sale_ids))
  ),
  totals as (select coalesce(sum(f.amount_cents), 0)::bigint as cents, count(*)::bigint as n from filtered f),
  per as (
    select f.customer_id, (array_agg(f.application_id order by f.application_id))[1] as application_id,
           sum(f.amount_cents)::bigint as cents, count(*)::bigint as n
    from filtered f group by f.customer_id
  )
  select coalesce(c.full_name, 'Cliente'), per.application_id, per.cents, per.n, t.cents, t.n
  from per
  cross join totals t
  left join public.customers c on c.id = per.customer_id
  order by per.cents desc
  limit 10;
$$;

revoke all on function public.store_home_summary(uuid) from public, anon;
revoke all on function public.store_fill_time(uuid) from public, anon;
revoke all on function public.store_pending_actions(uuid) from public, anon;
revoke all on function public.store_payout_by_customer(uuid, text[], text, date, date, uuid[]) from public, anon;
grant execute on function public.store_home_summary(uuid) to authenticated;
grant execute on function public.store_fill_time(uuid) to authenticated;
grant execute on function public.store_pending_actions(uuid) to authenticated;
grant execute on function public.store_payout_by_customer(uuid, text[], text, date, date, uuid[]) to authenticated;

-- 5. Customer list: two new filters, "lembretes" (open reminder in the notes, any date) and
-- "aniversario_hoje" (birthday today). Same signature, body and SECURITY INVOKER as 202611040073;
-- the base list is still limited by the customers policy, so a note never exposes a hidden customer.
create or replace function public.store_customer_list(
  p_store_id uuid,
  p_query text default '',
  p_filter text default '',
  p_neighborhood text default '',
  p_min_spent_cents bigint default null,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid, full_name text, cpf text, phone text, neighborhood text, city text, created_at timestamptz, birth_date date,
  purchase_count integer, spent_cents bigint, is_late boolean, last_status text, last_at timestamptz, application_count integer,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           lower(trim(coalesce(p_neighborhood, ''))) as hood,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select c.*
    from public.customers c, params p
    where c.store_id = p_store_id
      and (p.q = '' or lower(c.full_name) like '%' || p.q || '%'
           or (length(p.digits) >= 3 and (c.cpf like '%' || p.digits || '%' or c.phone like '%' || p.digits || '%')))
      and (p.hood = '' or lower(trim(coalesce(c.neighborhood, ''))) = p.hood)
  ),
  apps as (
    select a.customer_id, count(*)::integer as application_count, max(a.created_at) as last_at,
           (array_agg(a.status order by a.created_at desc))[1] as last_status
    from public.applications a
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  purchases as (
    select a.customer_id, count(*)::integer as purchase_count,
           coalesce(sum(s.sale_amount_cents) filter (where s.status <> 'cancelled'), 0)::bigint as spent_cents,
           bool_or(exists (select 1 from public.installments i, params p
                           where i.sale_id = s.id and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.due_on < p.today)) as is_late
    from public.sales s
    join public.applications a on a.id = s.application_id
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  filtered as (
    select b.id, b.full_name, b.cpf, b.phone, b.neighborhood, b.city, b.created_at, b.birth_date,
           coalesce(pu.purchase_count, 0) as purchase_count, coalesce(pu.spent_cents, 0)::bigint as spent_cents,
           coalesce(pu.is_late, false) as is_late, ap.last_status, ap.last_at, coalesce(ap.application_count, 0) as application_count
    from base b
    cross join params p
    left join apps ap on ap.customer_id = b.id
    left join purchases pu on pu.customer_id = b.id
    where (coalesce(p_filter, '') = ''
           or (p_filter = 'atraso' and coalesce(pu.is_late, false))
           or (p_filter = 'recorrentes' and coalesce(pu.purchase_count, 0) >= 2)
           or (p_filter = 'aniversario' and extract(month from b.birth_date) = extract(month from p.today))
           or (p_filter = 'inativos' and coalesce(ap.last_at, b.created_at) < (p.today - interval '6 months'))
           or (p_filter = 'aniversario_hoje' and extract(month from b.birth_date) = extract(month from p.today)
               and extract(day from b.birth_date) = extract(day from p.today))
           or (p_filter = 'lembretes' and exists (select 1 from public.store_customer_notes n
               where n.customer_id = b.id and n.store_id = b.store_id and not n.done and n.remind_on is not null)))
      and (p_min_spent_cents is null or coalesce(pu.spent_cents, 0) >= p_min_spent_cents)
  )
  select f.*, count(*) over () as total_count
  from filtered f, params p
  order by f.full_name
  offset (select (p.page - 1) * p.size from params p) limit (select p.size from params p);
$$;
