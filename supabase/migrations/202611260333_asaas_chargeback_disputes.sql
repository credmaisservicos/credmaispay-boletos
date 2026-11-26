create or replace function public.record_asaas_payment_review(p_event_id text, p_charge_id text, p_outcome text, p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if length(coalesce(p_event_id, '')) not between 1 and 200
    or coalesce(p_charge_id, '') !~ '^asaas:(sandbox|production):[A-Za-z0-9_-]+$'
    or length(p_charge_id) > 140 or p_amount_cents is null or p_amount_cents <= 0
    or p_outcome is null or p_outcome not in ('asaas:PAYMENT_REFUNDED', 'asaas:PAYMENT_PARTIALLY_REFUNDED',
      'asaas:PAYMENT_REFUND_IN_PROGRESS', 'asaas:PAYMENT_DELETED', 'asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'asaas:PAYMENT_CHARGEBACK_REQUESTED', 'asaas:PAYMENT_CHARGEBACK_DISPUTE', 'asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL') then
    raise exception 'invalid Asaas review event' using errcode = '22023';
  end if;
  insert into public.provider_webhook_events(provider, event_id, charge_id, amount_cents, processed_at, outcome)
  values ('asaas', p_event_id, p_charge_id, p_amount_cents, now(), p_outcome)
  on conflict (provider, event_id) do nothing;
  if found then
    perform public.flag_payment_review(p_charge_id, p_outcome, p_amount_cents);
  end if;
end; $$;
