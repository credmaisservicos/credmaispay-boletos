-- requires: contract-consent-payment-settlement.sql
-- Reuse an accepted sale and its historical installment charge.
select set_config('qa.entry_recovery.original_charge', current_setting('qa.contract_payment.charge_id'), true);
select set_config('qa.entry_recovery.review_event', 'qa-review-' || gen_random_uuid()::text, true);

update public.sales set entry_cents = 500, entry_status = 'pending'
where id = current_setting('qa.contract_payment.sale')::uuid;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
declare v_sale uuid := current_setting('qa.contract_payment.sale')::uuid;
  v_claim jsonb;
begin
  if not exists(select 1 from public.automatic_entry_charges_to_issue() where sale_id = v_sale) then
    raise exception 'accepted sale without a charge did not enter the retry queue';
  end if;
  v_claim := public.reserve_automatic_entry_payment(v_sale);
  if v_claim->>'reservation_id' is null then raise exception 'automatic entry did not reserve the sale'; end if;
  if (public.reserve_automatic_entry_payment(v_sale)->>'busy') is distinct from 'true' then
    raise exception 'second worker reserved the same entry';
  end if;
  perform public.release_sale_payment_creation((v_claim->>'reservation_id')::uuid);
  perform public.record_automatic_entry_charge(v_sale, 'uncertain');
  if not exists(select 1 from public.sales where id = v_sale and entry_issue_status = 'uncertain' and entry_issue_attempted_at is not null)
    or exists(select 1 from public.automatic_entry_charges_to_issue() where sale_id = v_sale) then
    raise exception 'uncertain entry was not persisted and temporarily removed from the queue';
  end if;
end $$;
reset role;

update public.sales set entry_charge_method = 'store_pix', entry_issue_attempted_at = now() - interval '16 minutes'
where id = current_setting('qa.contract_payment.sale')::uuid;
update public.installments set provider_charge_id = null
where id = current_setting('qa.contract_payment.installment')::uuid;

set local role service_role;
do $$
declare v_sale uuid := current_setting('qa.contract_payment.sale')::uuid;
  v_event text := current_setting('qa.entry_recovery.review_event');
  v_charge text := current_setting('qa.entry_recovery.original_charge');
begin
  if exists(select 1 from public.automatic_entry_charges_to_issue() where sale_id = v_sale)
    or (public.reserve_automatic_entry_payment(v_sale)->>'unavailable') is distinct from 'true' then
    raise exception 'automatic customer Pix overrode a manual choice';
  end if;
  perform public.record_asaas_payment_review(v_event, v_charge, 'asaas:PAYMENT_CHARGEBACK_REQUESTED', 5000);
  perform public.record_asaas_payment_review(v_event, v_charge, 'asaas:PAYMENT_CHARGEBACK_REQUESTED', 5000);
  perform public.record_asaas_payment_review(v_event || '-dispute', v_charge, 'asaas:PAYMENT_CHARGEBACK_DISPUTE', 5000);
  perform public.record_asaas_payment_review(v_event || '-reversal', v_charge, 'asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL', 5000);
  perform public.record_asaas_payment_review(v_event || '-long', 'asaas:production:' || repeat('a', 120), 'asaas:PAYMENT_REFUNDED', 5000);
  if not exists (select 1 from public.provider_webhook_events where event_id = v_event || '-long'
    and charge_id = 'asaas:production:' || repeat('a', 120)) then
    raise exception 'a valid prefixed Asaas charge ID did not fit in reconciliation';
  end if;
end $$;
reset role;

update public.sales set entry_charge_method = null where id = current_setting('qa.contract_payment.sale')::uuid;
insert into public.asaas_operations(store_id, environment, kind, operation_key, target_reference, request_hash, amount_cents, billing_type, external_reference, remote_id, state)
values (current_setting('qa.contract_payment.store')::uuid, 'sandbox', 'charge',
  'entrada-' || current_setting('qa.contract_payment.sale') || '-customer_pix-inicial',
  'entry:' || current_setting('qa.contract_payment.sale'), repeat('a',64), 500, 'PIX', 'cmp_entry_orphan', 'pay_entry_orphan', 'created');
set local role service_role;
do $$
declare v_sale uuid := current_setting('qa.contract_payment.sale')::uuid; v_reservation uuid;
begin
  if (public.reserve_entry_payment(v_sale, 'pix_auto')->>'charge_pending') is distinct from 'true'
    or (public.reserve_entry_payment(v_sale, 'card')->>'charge_pending') is distinct from 'true' then
    raise exception 'another payment modality was allowed before the unattached charge was recovered';
  end if;
  v_reservation := (public.reserve_entry_payment(v_sale, 'customer_pix')->>'reservation_id')::uuid;
  if v_reservation is null then raise exception 'the same modality could not recover its charge'; end if;
  perform public.release_sale_payment_creation(v_reservation);
  update public.asaas_operations set state = 'closed' where target_reference = 'entry:' || v_sale::text;
  if public.claim_initial_asaas_entry(current_setting('qa.contract_payment.store')::uuid, 'sandbox',
    'entrada-' || v_sale::text || '-customer_pix-inicial', 'entry:' || v_sale::text, repeat('a',64), 500, 'cmp_entry_orphan') is not null then
    raise exception 'an automatic retry recreated a generation already closed at Asaas';
  end if;
end $$;
reset role;

do $$
declare v_event uuid; v_outcome text; v_store uuid; v_amount bigint; v_charge text := current_setting('qa.entry_recovery.original_charge');
begin
  select id into v_event from public.provider_webhook_events
  where provider = 'asaas' and event_id = current_setting('qa.entry_recovery.review_event');
  select outcome, store_id, amount_cents into v_outcome, v_store, v_amount from private.reconciliation_items() where ref = v_event::text;
  if v_outcome is distinct from 'asaas:PAYMENT_CHARGEBACK_REQUESTED'
    or v_store is distinct from current_setting('qa.contract_payment.store')::uuid then
    raise exception 'chargeback disappeared after its current charge link was cleared';
  end if;
  if v_amount is not null then raise exception 'the original receipt amount was counted as a chargeback amount'; end if;
  if (select count(*) from private.reconciliation_items() r join public.provider_webhook_events e on r.ref=e.id::text
    where e.event_id in (current_setting('qa.entry_recovery.review_event') || '-dispute', current_setting('qa.entry_recovery.review_event') || '-reversal')
      and r.store_id=v_store and r.outcome=e.outcome and r.amount_cents is null) <> 2 then
    raise exception 'the dispute updates did not appear in reconciliation';
  end if;
  if (select count(*) from public.audit_events where event_type = 'payment.needs_review'
    and details->>'charge_id' = v_charge and details->>'outcome' = 'asaas:PAYMENT_CHARGEBACK_REQUESTED') <> 1 then
    raise exception 'review event was not logged exactly once';
  end if;
  if (select status from public.installments where id = current_setting('qa.contract_payment.installment')::uuid) <> 'paid' then
    raise exception 'chargeback review changed the existing settlement';
  end if;
end $$;

select 'QA_ENTRY_AND_WEBHOOK_RECONCILIATION: entry retry claims, manual choice, historical charge and duplicate event';
