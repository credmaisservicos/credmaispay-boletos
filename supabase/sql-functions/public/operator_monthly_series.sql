CREATE OR REPLACE FUNCTION public.operator_monthly_series(p_months integer DEFAULT 12, p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(month date, applications bigint, approved bigint, rejected bigint, sales bigint, sold_cents bigint, overdue_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_first date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 36) - 1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with months as (
    select g.month::date as month from generate_series(v_first::timestamp, v_today::timestamp, interval '1 month') as g(month)
  ), apps as (
    select date_trunc('month', coalesce(a.submitted_at, a.created_at) at time zone 'America/Sao_Paulo')::date as month,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected
    from public.applications a
    where a.status <> 'draft' and coalesce(a.submitted_at, a.created_at) >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or a.store_id = p_store_id)
    group by 1
  ), sold as (
    select date_trunc('month', s.created_at at time zone 'America/Sao_Paulo')::date as month, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s
    where s.status <> 'cancelled' and s.created_at >= (v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or s.store_id = p_store_id)
    group by 1
  ), late as (
    select date_trunc('month', i.due_on)::date as month, sum(i.amount_cents) as overdue_cents
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today and i.due_on >= v_first
      and (p_store_id is null or i.store_id = p_store_id)
    group by 1
  )
  select m.month, coalesce(a.applications, 0)::bigint, coalesce(a.approved, 0)::bigint, coalesce(a.rejected, 0)::bigint,
    coalesce(s.sales, 0)::bigint, coalesce(s.sold_cents, 0)::bigint, coalesce(l.overdue_cents, 0)::bigint
  from months m
  left join apps a on a.month = m.month
  left join sold s on s.month = m.month
  left join late l on l.month = m.month
  order by m.month;
end;
$$;
