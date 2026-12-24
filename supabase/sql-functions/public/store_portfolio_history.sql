CREATE OR REPLACE FUNCTION public.store_portfolio_history() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=private.store_module_access('financeiro_ler');
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_month date:=date_trunc('month',v_today::timestamp)::date;
begin
  if coalesce(public.store_billing_block(v_store),true) then raise exception 'portfolio read access required' using errcode='42501'; end if;
  return jsonb_build_object('current',(select to_jsonb(p)-'store_id' from private.store_portfolio_positions(array[v_store],v_today) p),
    'months',(select jsonb_agg(jsonb_build_object('month',m.month_start,'captured_at',h.captured_at,'open_cents',h.open_cents,
      'overdue_cents',h.overdue_cents,'late_customers',h.late_customers) order by m.month_start desc)
    from (select (v_month-make_interval(months=>k))::date month_start from generate_series(0,11) k) m
    left join private.store_portfolio_snapshots h on h.store_id=v_store and h.month_start=m.month_start));
end;
$$;
