CREATE OR REPLACE FUNCTION public.record_asaas_payment_review(p_event_id text, p_charge_id text, p_outcome text, p_amount_cents bigint, p_refunded_cents bigint DEFAULT NULL::bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if length(coalesce(p_event_id,'')) not between 1 and 200
    or coalesce(p_charge_id,'') !~ '^asaas:(sandbox|production):[A-Za-z0-9_-]+$'
    or length(p_charge_id)>140 or p_amount_cents is null or p_amount_cents<=0
    or p_outcome is null or p_outcome not in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED',
      'asaas:PAYMENT_REFUND_IN_PROGRESS','asaas:PAYMENT_DELETED','asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'asaas:PAYMENT_CHARGEBACK_REQUESTED','asaas:PAYMENT_CHARGEBACK_DISPUTE','asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    or (p_refunded_cents is not null and (
      (p_outcome='asaas:PAYMENT_REFUNDED' and p_refunded_cents<>p_amount_cents)
      or (p_outcome='asaas:PAYMENT_PARTIALLY_REFUNDED' and p_refunded_cents not between 1 and p_amount_cents-1)
      or p_outcome not in ('asaas:PAYMENT_REFUNDED','asaas:PAYMENT_PARTIALLY_REFUNDED')
    )) then raise exception 'invalid Asaas review event' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('asaas:'||p_charge_id,0));
  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,processed_at,outcome,asaas_refunded_cents)
  values('asaas',p_event_id,p_charge_id,p_amount_cents,now(),p_outcome,p_refunded_cents)
  on conflict(provider,event_id) do nothing;
  if found then
    perform public.flag_payment_review(p_charge_id,p_outcome,p_amount_cents);
  elsif p_refunded_cents is not null then
    update public.provider_webhook_events set asaas_refunded_cents=p_refunded_cents
    where provider='asaas' and event_id=p_event_id and charge_id=p_charge_id and outcome=p_outcome
      and amount_cents=p_amount_cents and asaas_refunded_cents is null;
  end if;
end;
$_$;
