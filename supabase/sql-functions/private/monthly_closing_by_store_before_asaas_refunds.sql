CREATE OR REPLACE FUNCTION private.monthly_closing_by_store_before_asaas_refunds(p_month date) RETURNS TABLE(store_id uuid, name text, received_cents bigint, payouts_cents bigint, commission_cents bigint, fees_cents bigint, result_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_from timestamptz := (date_trunc('month', p_month)::date)::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  if not ((select private.operator_can('finance')) or (select private.operator_can('settings'))) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with r as (
    select s.id as store_id, s.name,
      (select coalesce(sum(coalesce(i.paid_amount_cents, i.amount_cents)), 0) from public.installments i where i.store_id = s.id and i.status = 'paid' and i.paid_at >= v_from and i.paid_at < v_to)
      + (select coalesce(sum(x.entry_cents), 0) from public.sales x where x.store_id = s.id and x.entry_paid_at >= v_from and x.entry_paid_at < v_to)
      + (select coalesce(sum(coalesce(ai.paid_amount_cents, ai.amount_cents)), 0) from public.agreement_installments ai where ai.store_id = s.id and ai.status = 'paid' and ai.paid_at >= v_from and ai.paid_at < v_to) as received,
      (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.store_id = s.id and p.status <> 'cancelled' and p.created_at >= v_from and p.created_at < v_to) as payouts,
      (select coalesce(sum(p.commission_cents), 0) from public.store_payouts p where p.store_id = s.id and p.status <> 'cancelled' and p.created_at >= v_from and p.created_at < v_to) as commission,
      (select coalesce(sum(f.amount_cents), 0) from public.store_fees f where f.store_id = s.id and f.status = 'paid' and f.paid_at >= v_from and f.paid_at < v_to) as fees
    from public.stores s where s.slug not like 'loja-teste-qa-%'
  )
  select r.store_id, r.name, r.received::bigint, r.payouts::bigint, r.commission::bigint, r.fees::bigint, (r.received - r.payouts + r.fees)::bigint
  from r where r.received > 0 or r.payouts > 0 or r.fees > 0 order by 7 desc;
end; $$;
