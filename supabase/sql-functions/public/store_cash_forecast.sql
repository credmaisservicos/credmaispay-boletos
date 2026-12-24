CREATE OR REPLACE FUNCTION public.store_cash_forecast(p_from date, p_to date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id());
  v_advances boolean:=(select private.store_can('repasses_ler'));
  v_fees boolean:=(select private.store_can('mensalidade_ler'));
  v_topups boolean:=(select private.store_can('consultas_recarregar'));
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_from timestamptz;
  v_to timestamptz;
begin
  if v_store is null or not (v_advances or v_fees or v_topups) or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'cash forecast access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<v_today or p_from>p_to or p_to>v_today+90 then
    raise exception 'invalid cash forecast period' using errcode='22023';
  end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with open_advances as materialized (
      select case when status in ('pending','processing') and (case when eligible_at is null then approved_at+interval '24 hours' when approved_at is not null then greatest(eligible_at,approved_at) end)>=now()
        then (case when eligible_at is null then approved_at+interval '24 hours' when approved_at is not null then greatest(eligible_at,approved_at) end) end expected_at,amount_cents
      from public.store_payouts where v_advances and store_id=v_store and status in ('awaiting_approval','pending','processing','failed')
    ), open_fees as materialized (
      select due_on,amount_cents from public.store_fees where v_fees and store_id=v_store and status='open' and due_on<=p_to
    ), monthly_candidates as (
      -- The anniversary and eligibility are the same as generate_monthly_fees. Existing rows keep their exact value.
      select m.due_on,coalesce(s.monthly_fee_cents,t.monthly_fee_cents) cents,
        s.monthly_fee_cents is null and exists(select 1 from private.platform_tariff_releases r
          where r.applied_at is null and r.blocked_at is null and r.effective_on<=m.due_on
            and r.previous_values->'monthly_fee_cents' is distinct from r.next_values->'monthly_fee_cents') as uncertain
      from public.stores s cross join lateral (
        select (s.billing_start_on+make_interval(months=>k))::date as due_on from generate_series(0,600) as k
      ) m join private.platform_tariff_periods() t on t.period @> m.due_on
      where v_fees and s.id=v_store and s.active and m.due_on between p_from and p_to
        and (s.monthly_fee_since is null or m.due_on>=s.monthly_fee_since)
        and not exists(select 1 from public.store_fees f where f.store_id=s.id and f.kind='monthly' and f.reference_month=m.due_on)
    ), flows as (
      select (expected_at at time zone 'America/Sao_Paulo')::date as flow_day,amount_cents advances,0::bigint fees,0::bigint estimated,0::bigint topups,0 unknown_fees
      from open_advances where expected_at>=v_from and expected_at<v_to
      union all
      select due_on,0,amount_cents,0,0,0 from open_fees where due_on>=p_from
      union all
      select due_on,0,0,case when uncertain then 0 else cents end,0,case when uncertain then 1 else 0 end
      from monthly_candidates where uncertain or cents>0
      union all
      select (charge_expires_at at time zone 'America/Sao_Paulo')::date,0,0,0,amount_cents,0 from public.store_credit_topups
      where v_topups and store_id=v_store and status='open' and charge_id is not null and pix_copy_paste is not null
        and charge_expires_at>now() and charge_expires_at>=v_from and charge_expires_at<v_to
    ), daily as (
      select flow_day as "day",sum(advances) advances_cents,sum(fees) fees_cents,sum(estimated) estimated_cents,sum(topups) topups_cents,sum(unknown_fees) unknown_fees
      from flows group by flow_day
    ) select jsonb_build_object('can_advances',v_advances,'can_fees',v_fees,'can_topups',v_topups,
      'undated_advances_cents',case when v_advances then (select coalesce(sum(amount_cents),0) from open_advances where expected_at is null) end,
      'overdue_fees_cents',case when v_fees then (select coalesce(sum(amount_cents),0) from open_fees where due_on<v_today) end,
      'days',coalesce((select jsonb_agg(to_jsonb(d) order by d."day") from daily d),'[]'::jsonb))
  );
end;
$$;
