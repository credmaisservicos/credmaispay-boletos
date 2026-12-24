-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

drop function if exists public.financial_report(date, date);

-- function: public.financial_report
CREATE OR REPLACE FUNCTION public.financial_report(p_from date, p_to date, p_store_id uuid DEFAULT NULL, p_segment text DEFAULT NULL) RETURNS TABLE(month date, installments_received_cents bigint, late_charges_cents bigint, entries_received_cents bigint, payouts_generated_cents bigint, commission_cents bigint, fees_received_cents bigint, credmais_revenue_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  return query
  with visible_stores as (
    select st.id from public.stores st
    where (p_store_id is null or st.id = p_store_id)
      and (p_segment is null or st.segment = p_segment)
  ), months as (
    select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date as month
  ), inst as (
    select date_trunc('month', i.paid_at at time zone 'America/Sao_Paulo')::date as month,
      sum(coalesce(i.paid_amount_cents, i.amount_cents)) as received, sum(i.late_charges_cents) as late
    from (
      select i.paid_at, i.paid_amount_cents, i.amount_cents, i.late_charges_cents from public.installments i where i.status = 'paid' and i.store_id in (select id from visible_stores)
      union all
      select ai.paid_at, ai.paid_amount_cents, ai.amount_cents, ai.late_charges_cents from public.agreement_installments ai where ai.status = 'paid' and ai.store_id in (select id from visible_stores)
    ) i
    where i.paid_at is not null
      and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), entries as (
    select date_trunc('month', s.entry_paid_at at time zone 'America/Sao_Paulo')::date as month, sum(s.entry_cents) as received
    from public.sales s
    where s.entry_status = 'paid' and s.entry_paid_at is not null
      and s.store_id in (select id from visible_stores)
      and (s.entry_paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), payouts as (
    select date_trunc('month', p.created_at at time zone 'America/Sao_Paulo')::date as month,
      sum(p.amount_cents) as amount, sum(p.commission_cents) as commission
    from public.store_payouts p
    where p.status <> 'cancelled' and p.store_id in (select id from visible_stores) and (p.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  ), fees as (
    select date_trunc('month', f.paid_at at time zone 'America/Sao_Paulo')::date as month, sum(f.amount_cents) as received
    from public.store_fees f
    where f.status = 'paid' and f.paid_at is not null
      and f.store_id in (select id from visible_stores)
      and (f.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by 1
  )
  select m.month,
    coalesce(inst.received, 0)::bigint, coalesce(inst.late, 0)::bigint, coalesce(entries.received, 0)::bigint,
    coalesce(payouts.amount, 0)::bigint, coalesce(payouts.commission, 0)::bigint, coalesce(fees.received, 0)::bigint,
    (coalesce(inst.received, 0) + coalesce(entries.received, 0) - coalesce(payouts.amount, 0) + coalesce(fees.received, 0))::bigint
  from months m
  left join inst on inst.month = m.month
  left join entries on entries.month = m.month
  left join payouts on payouts.month = m.month
  left join fees on fees.month = m.month
  order by m.month;
end;
$$;
-- end function: public.financial_report

revoke all on function public.financial_report(date, date, uuid, text) from public, anon;
grant execute on function public.financial_report(date, date, uuid, text) to authenticated;
notify pgrst, 'reload schema';
