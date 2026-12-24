CREATE OR REPLACE FUNCTION private.asaas_dispute_resolved(p_charge_id text, p_disputed_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists(
    select 1 from public.provider_webhook_events e where e.provider='asaas' and e.charge_id=p_charge_id
      and e.outcome='asaas:PAYMENT_REFUNDED' and e.asaas_refunded_cents is not null
  ) or exists(
    select 1 from public.provider_webhook_events e
    join public.asaas_webhook_log w on w.event_id=e.event_id
    where e.provider='asaas' and e.charge_id=p_charge_id and e.received_at>p_disputed_at
      and e.outcome in ('duplicate','installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','agreement_installment_paid','bundle_paid')
      and w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED')
      and w.outcome in ('duplicate','installment_paid','entry_paid','fee_paid','topup_paid','payoff_paid','agreement_installment_paid','bundle_paid')
  );
$$;
