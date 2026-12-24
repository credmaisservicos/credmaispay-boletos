CREATE OR REPLACE FUNCTION public.store_portfolio_health(p_days integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_open bigint; v_overdue bigint; v_late_customers bigint;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select coalesce(sum(i.amount_cents), 0), coalesce(sum(i.amount_cents) filter (where i.due_on < v_today), 0),
    count(distinct a.customer_id) filter (where i.due_on < v_today)
  into v_open, v_overdue, v_late_customers
  from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
  where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;

  return jsonb_build_object('days', v_days, 'open_cents', v_open, 'overdue_cents', v_overdue, 'late_customers', v_late_customers,
    'periods', (select jsonb_agg(p order by p ->> 'offset') from (
      select jsonb_build_object(
        'offset', k,
        'submitted', count(*) filter (where a.submitted_at is not null),
        'approved', count(*) filter (where a.status in ('approved', 'sale_completed', 'expired')),
        'rejected', count(*) filter (where a.status = 'rejected'),
        'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled'
          and s.created_at >= now() - make_interval(days => v_days * (k + 1)) and s.created_at < now() - make_interval(days => v_days * k)),
        'avg_minutes', (select round(avg(extract(epoch from (d.first_at - a2.submitted_at)) / 60)) from public.applications a2
          cross join lateral (select min(dd.created_at) as first_at from public.application_decisions dd where dd.application_id = a2.id) d
          where a2.store_id = v_store and d.first_at >= a2.submitted_at
            and a2.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a2.submitted_at < now() - make_interval(days => v_days * k))
      ) as p
      from generate_series(0, 1) as k
      left join public.applications a on a.store_id = v_store
        and a.submitted_at >= now() - make_interval(days => v_days * (k + 1)) and a.submitted_at < now() - make_interval(days => v_days * k)
      group by k
    ) q));
end; $$;
