CREATE OR REPLACE FUNCTION private.reconciliation_items() RETURNS TABLE(kind text, ref text, happened_at timestamp with time zone, charge_id text, amount_cents bigint, outcome text, store_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.kind,r.ref,r.happened_at,r.charge_id,coalesce(e.asaas_refunded_cents,r.amount_cents),r.outcome,r.store_id
  from private.reconciliation_items_before_asaas_refunds() r
  left join public.provider_webhook_events e on e.id=(
    case when r.kind='payment_problem' and r.outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED') then r.ref::uuid end
  )
  where case when r.outcome in ('asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    then not private.asaas_dispute_resolved(r.charge_id,r.happened_at) else true end
    and (e.asaas_refunded_cents is null or not exists(
      select 1 from public.provider_webhook_events p join private.asaas_installment_refunds f on f.payment_event_id=p.id
      where p.provider='asaas' and p.charge_id=r.charge_id and p.outcome='installment_paid'
        and f.total_refunded_cents>=e.asaas_refunded_cents
    ));
$$;
