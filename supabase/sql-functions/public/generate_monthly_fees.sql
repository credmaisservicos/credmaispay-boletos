CREATE OR REPLACE FUNCTION public.generate_monthly_fees() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_setup integer; v_monthly integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform private.apply_due_platform_tariff(v_today);
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
  select s.id,'setup',s.billing_start_on,coalesce(s.setup_fee_cents,t.setup_fee_cents),s.billing_start_on
  from public.stores s join private.platform_tariff_periods() t on t.period @> s.billing_start_on
  where s.active and s.billing_start_on<=v_today and coalesce(s.setup_fee_cents,t.setup_fee_cents)>0
  on conflict do nothing;
  get diagnostics v_setup=row_count;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on)
  select s.id,'monthly',p.period_start,coalesce(s.monthly_fee_cents,t.monthly_fee_cents),p.period_start
  from public.stores s
  cross join lateral (select (s.billing_start_on+make_interval(months=>k))::date as period_start from generate_series(0,600) k) p
  join private.platform_tariff_periods() t on t.period @> p.period_start
  where s.active and s.billing_start_on<=v_today and p.period_start<=v_today and coalesce(s.monthly_fee_cents,t.monthly_fee_cents)>0
    and (s.monthly_fee_since is null or p.period_start>=s.monthly_fee_since)
  on conflict do nothing;
  get diagnostics v_monthly=row_count;
  return v_setup+v_monthly;
end;
$$;
