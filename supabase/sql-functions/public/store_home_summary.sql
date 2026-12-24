CREATE OR REPLACE FUNCTION public.store_home_summary(p_store_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
