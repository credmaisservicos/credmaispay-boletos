CREATE OR REPLACE FUNCTION public.asaas_refund_case(p_id uuid) RETURNS TABLE(event_id text, charge_id text, outcome text, amount_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.event_id,e.charge_id,e.outcome,e.amount_cents
  from public.provider_webhook_events e join public.bank_charge_history h on h.charge_id=e.charge_id
  where (select private.operator_can('finance')) and (select private.recent_mfa(300))
    and e.id=p_id and e.provider='asaas' and h.target_kind='installment'
    and e.outcome in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED');
$$;
