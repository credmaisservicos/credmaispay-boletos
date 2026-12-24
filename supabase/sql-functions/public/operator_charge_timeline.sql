CREATE OR REPLACE FUNCTION public.operator_charge_timeline(p_charge_id text) RETURNS TABLE(event text, happened_at timestamp with time zone, amount_cents bigint, reference uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(production|sandbox):pay_[A-Za-z0-9_-]{1,80}$' then return; end if;
  return query
  with charge_sale as (
    select coalesce(s.id,i.sale_id,a.sale_id,b.sale_id,q.sale_id) as sale_id
    from public.bank_charge_history h
    left join public.sales s on h.target_kind='entry' and s.id=h.target_id and s.store_id=h.store_id
    left join public.installments i on h.target_kind='installment' and i.id=h.target_id and i.store_id=h.store_id
    left join public.agreement_installments ai on h.target_kind='agreement_installment' and ai.id=h.target_id and ai.store_id=h.store_id
    left join public.agreements a on a.id=ai.agreement_id and a.store_id=h.store_id
    left join public.installment_bundles b on h.target_kind='bundle' and b.id=h.target_id and b.store_id=h.store_id
    left join public.sale_payoffs q on h.target_kind='payoff' and q.id=h.target_id and q.store_id=h.store_id
    where h.charge_id=p_charge_id
  ), trail as (
    select w.event_type as kind,w.received_at as event_at,
      case when w.event_type in ('PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED') then e.asaas_refunded_cents
        when w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED') then e.amount_cents end as cents,null::uuid as id
    from public.asaas_webhook_log w
    left join public.provider_webhook_events e on e.event_id=w.event_id and e.charge_id=p_charge_id
    where w.remote_id=split_part(p_charge_id,':',3) and w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED',
      'PAYMENT_REFUND_IN_PROGRESS','PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED',
      'PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    union all
    select 'PAYOUT_'||upper(p.status),coalesce(p.completed_at,p.processing_started_at,p.approved_at,p.created_at),p.amount_cents,p.id
    from public.store_payouts p join charge_sale c on c.sale_id=p.sale_id
    where p.source='advance'
  )
  select t.kind,t.event_at,t.cents,t.id from trail t order by t.event_at desc limit 30;
end;
$_$;
