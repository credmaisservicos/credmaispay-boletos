CREATE OR REPLACE FUNCTION public.payout_monthly(p_months integer DEFAULT 12) RETURNS TABLE(month date, completed_cents bigint, payouts bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_first date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 36) - 1))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select g.month::date, coalesce(sum(p.amount_cents), 0)::bigint, count(p.id)::bigint
  from generate_series(v_first::timestamp, (now() at time zone 'America/Sao_Paulo')::date::timestamp, interval '1 month') as g(month)
  left join public.store_payouts p on p.status = 'completed'
    and date_trunc('month', p.completed_at at time zone 'America/Sao_Paulo') = g.month
  group by g.month order by g.month;
end;
$$;
