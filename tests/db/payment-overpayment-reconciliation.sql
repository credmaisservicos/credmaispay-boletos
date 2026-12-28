-- requires: contract-consent-payment-settlement.sql
select set_config('qa.overpayment.sale', gen_random_uuid()::text, true);
select set_config('qa.overpayment.application', gen_random_uuid()::text, true);
select set_config('qa.overpayment.installment', gen_random_uuid()::text, true);
select set_config('qa.overpayment.fee', gen_random_uuid()::text, true);
select set_config('qa.overpayment.topup', gen_random_uuid()::text, true);
select set_config('qa.overpayment.entry_charge', 'asaas:production:overpay_entry_' || replace(gen_random_uuid()::text, '-', ''), true);
select set_config('qa.overpayment.fee_charge', 'asaas:production:overpay_fee_' || replace(gen_random_uuid()::text, '-', ''), true);
select set_config('qa.overpayment.topup_charge', 'asaas:production:overpay_topup_' || replace(gen_random_uuid()::text, '-', ''), true);
select set_config('qa.overpayment.entry_event', 'qa-overpay-entry-' || gen_random_uuid()::text, true);
select set_config('qa.overpayment.fee_event', 'qa-overpay-fee-' || gen_random_uuid()::text, true);
select set_config('qa.overpayment.topup_event', 'qa-overpay-topup-' || gen_random_uuid()::text, true);

insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.overpayment.application')::uuid,gen_random_uuid(),current_setting('qa.contract_payment.store')::uuid,
  current_setting('qa.contract_payment.customer')::uuid,6000,1000,1,5000,current_date+30,
  current_setting('qa.contract_payment.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,
  installment_cents,total_installments_cents,created_by)
values(current_setting('qa.overpayment.sale')::uuid,current_setting('qa.contract_payment.store')::uuid,
  current_setting('qa.overpayment.application')::uuid,6000,1000,1,5000,5000,current_setting('qa.contract_payment.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values(current_setting('qa.overpayment.installment')::uuid,current_setting('qa.contract_payment.store')::uuid,
  current_setting('qa.overpayment.sale')::uuid,1,current_date+30,5000);
set constraints sales_create_contract, sales_zz_require_contract immediate;
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Overpayment QA',
  accepted_sha256=body_sha256,accepted_pdf_sha256=repeat('a',64),
  accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.overpayment.sale')::uuid and status='pending';
set constraints all immediate;

insert into public.store_fees(id,store_id,kind,reference_month,due_on,amount_cents,charge_id)
values(current_setting('qa.overpayment.fee')::uuid,current_setting('qa.contract_payment.store')::uuid,'monthly',
  date_trunc('month',current_date)::date,current_date+7,1000,null);
insert into public.store_credit_topups(id,store_id,amount_cents,charge_id,created_by)
values(current_setting('qa.overpayment.topup')::uuid,current_setting('qa.contract_payment.store')::uuid,5000,
  null,current_setting('qa.contract_payment.owner')::uuid);
insert into public.bank_charge_history(charge_id,target_kind,target_id,store_id,amount_cents,expires_at)
values(current_setting('qa.overpayment.entry_charge'),'entry',current_setting('qa.overpayment.sale')::uuid,
    current_setting('qa.contract_payment.store')::uuid,1000,now()+interval '1 day');
update public.store_fees set charge_id=current_setting('qa.overpayment.fee_charge') where id=current_setting('qa.overpayment.fee')::uuid;
update public.store_credit_topups set charge_id=current_setting('qa.overpayment.topup_charge') where id=current_setting('qa.overpayment.topup')::uuid;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare v_entry_event uuid; v_fee_event uuid; v_topup_event uuid;
begin
  if public.record_provider_payment('asaas',current_setting('qa.overpayment.entry_event'),current_setting('qa.overpayment.entry_charge'),1100,now()) is distinct from 'amount_above_entry'
    or public.record_provider_payment('asaas',current_setting('qa.overpayment.fee_event'),current_setting('qa.overpayment.fee_charge'),1100,now()) is distinct from 'amount_above_fee'
    or public.record_provider_payment('asaas',current_setting('qa.overpayment.topup_event'),current_setting('qa.overpayment.topup_charge'),5100,now()) is distinct from 'amount_above_topup' then
    raise exception 'payment above its entry, fee or top-up was settled';
  end if;
  select id into v_entry_event from public.provider_webhook_events where provider='asaas' and event_id=current_setting('qa.overpayment.entry_event');
  select id into v_fee_event from public.provider_webhook_events where provider='asaas' and event_id=current_setting('qa.overpayment.fee_event');
  select id into v_topup_event from public.provider_webhook_events where provider='asaas' and event_id=current_setting('qa.overpayment.topup_event');
  perform set_config('qa.overpayment.entry_event_id',v_entry_event::text,true);
  perform set_config('qa.overpayment.fee_event_id',v_fee_event::text,true);
  perform set_config('qa.overpayment.topup_event_id',v_topup_event::text,true);
end $$;

do $$
begin
  if not exists(select 1 from private.reconciliation_items() where ref=current_setting('qa.overpayment.entry_event_id') and outcome='amount_above_entry' and amount_cents=1100)
    or not exists(select 1 from private.reconciliation_items() where ref=current_setting('qa.overpayment.fee_event_id') and outcome='amount_above_fee' and amount_cents=1100)
    or not exists(select 1 from private.reconciliation_items() where ref=current_setting('qa.overpayment.topup_event_id') and outcome='amount_above_topup' and amount_cents=5100)
    or (select entry_status from public.sales where id=current_setting('qa.overpayment.sale')::uuid) <> 'pending'
    or (select status from public.store_fees where id=current_setting('qa.overpayment.fee')::uuid) <> 'open'
    or (select status from public.store_credit_topups where id=current_setting('qa.overpayment.topup')::uuid) <> 'open' then
    raise exception 'an overpayment was hidden or changed its target';
  end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2',
  'sub',current_setting('qa.contract_payment.finance'),
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
do $$
begin
  perform public.record_external_reconciliation('payment_problem',current_setting('qa.overpayment.entry_event_id'),'amount_above_entry','external_credit',
    'Excedente identificado','QA: crédito externo comprovado');
  perform public.record_external_reconciliation('payment_problem',current_setting('qa.overpayment.fee_event_id'),'amount_above_fee','external_refund',
    'Excedente identificado','QA: devolução externa comprovada');
  perform public.record_external_reconciliation('payment_problem',current_setting('qa.overpayment.topup_event_id'),'amount_above_topup','external_adjustment',
    'Excedente identificado','QA: ajuste externo comprovado');
end $$;

do $$
begin
  if exists(select 1 from private.reconciliation_items() where ref in
      (current_setting('qa.overpayment.entry_event_id'),current_setting('qa.overpayment.fee_event_id'),current_setting('qa.overpayment.topup_event_id')))
    or (select entry_status from public.sales where id=current_setting('qa.overpayment.sale')::uuid) <> 'pending'
    or (select status from public.store_fees where id=current_setting('qa.overpayment.fee')::uuid) <> 'open'
    or (select status from public.store_credit_topups where id=current_setting('qa.overpayment.topup')::uuid) <> 'open'
    or (select count(*) from public.reconciliation_reviews where kind='payment'
      and ref in (current_setting('qa.overpayment.entry_event_id'),current_setting('qa.overpayment.fee_event_id'),current_setting('qa.overpayment.topup_event_id'))
      and resolution_type in ('external_credit','external_refund','external_adjustment')) <> 3 then
    raise exception 'manual overpayment review moved money or did not close the queue';
  end if;
end $$;
select 'QA_PAYMENT_OVERPAYMENT_RECONCILIATION: entry, fee and top-up overpayments remain visible and require an evidenced manual treatment';
