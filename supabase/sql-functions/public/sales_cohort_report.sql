CREATE OR REPLACE FUNCTION public.sales_cohort_report(p_from date) RETURNS TABLE(month text, sales bigint, sold_cents bigint, cancelled bigint, financed_cents bigint, paid_cents bigint, late_cents bigint, late30_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with s as (
    select x.id, to_char(x.created_at at time zone 'America/Sao_Paulo', 'YYYY-MM') as month, x.sale_amount_cents, x.status
    from public.sales x where x.created_at >= (p_from::timestamp at time zone 'America/Sao_Paulo')
  ), i as (
    select s.month, sum(x.amount_cents) as financed,
      coalesce(sum(x.amount_cents) filter (where x.status = 'paid'), 0) as paid,
      coalesce(sum(x.amount_cents) filter (where x.status <> 'paid' and x.due_on < v_today), 0) as late,
      coalesce(sum(x.amount_cents) filter (where x.status <> 'paid' and v_today - x.due_on > 30), 0) as late30
    from s join public.installments x on x.sale_id = s.id
    where x.status <> 'cancelled'
    group by s.month
  ), m as (
    select s.month, count(*) as sales, sum(s.sale_amount_cents) as sold, count(*) filter (where s.status = 'cancelled') as cancelled
    from s group by s.month
  )
  select m.month, m.sales::bigint, m.sold::bigint, m.cancelled::bigint,
    coalesce(i.financed, 0)::bigint, coalesce(i.paid, 0)::bigint, coalesce(i.late, 0)::bigint, coalesce(i.late30, 0)::bigint
  from m left join i on i.month = m.month
  order by m.month desc;
end;
$$;
