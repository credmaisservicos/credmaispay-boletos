-- The sales chart consumes only amounts sold. Keep the full series for the other operator panels.
create function public.operator_sales_monthly_totals(p_months integer default 12,p_store_id uuid default null)
returns table(month date,sold_cents bigint)
language plpgsql stable security invoker set search_path='' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_first date := (date_trunc('month',now() at time zone 'America/Sao_Paulo') - make_interval(months=>least(greatest(coalesce(p_months,12),1),36)-1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  return query
  with months as (
    select g.month::date as month
    from generate_series(v_first::timestamp,v_today::timestamp,interval '1 month') as g(month)
  ), sold as (
    select date_trunc('month',s.created_at at time zone 'America/Sao_Paulo')::date as month,
      sum(s.sale_amount_cents) as cents
    from public.sales s
    where s.status<>'cancelled' and s.created_at>=(v_first::timestamp at time zone 'America/Sao_Paulo')
      and (p_store_id is null or s.store_id=p_store_id)
    group by 1
  )
  select m.month,coalesce(s.cents,0)::bigint
  from months m left join sold s on s.month=m.month
  order by m.month;
end;
$$;

revoke all on function public.operator_sales_monthly_totals(integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operator_sales_monthly_totals(integer,uuid) to authenticated;
notify pgrst,'reload schema';
