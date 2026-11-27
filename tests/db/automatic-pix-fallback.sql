-- requires: payment-method-exclusivity.sql
update public.sales set entry_status='paid',late_fee_bps=0,late_interest_monthly_bps=0
where id=current_setting('qa.payments.sale')::uuid;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  v_store uuid := current_setting('qa.payments.store')::uuid;
  v_sale uuid := current_setting('qa.payments.sale')::uuid;
  v_item uuid := current_setting('qa.payments.installment')::uuid;
  v_operation uuid;
  v_expiry timestamptz := now()+interval '1 day';
  v_result text;
begin
  insert into public.pix_automatic_authorizations(sale_id,store_id,environment,remote_id,status,frequency,value_cents,customer_id)
  values(v_sale,v_store,'sandbox','auth_fallback_qa','active','MONTHLY',5000,'cus_fallback_qa');
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,
    external_reference,customer_id,remote_id,state)
  values(v_store,'sandbox','charge','pix-automatico-'||v_item,'installment:'||v_item,repeat('d',64),5000,'PIX',
    'cmp_fallback_qa','cus_fallback_qa','pay_fallback_qa','created') returning id into v_operation;
  if public.attach_automatic_pix_fallback(v_operation,'auth_other','instruction_qa','pay_fallback_qa',5000,'pix',v_expiry) is distinct from 'charge_unavailable'
    or public.attach_automatic_pix_fallback(v_operation,'auth_fallback_qa','instruction_qa','pay_fallback_qa',4999,'pix',v_expiry) is distinct from 'amount_changed' then
    raise exception 'unrelated authorization or value was accepted';
  end if;
  v_result := public.attach_automatic_pix_fallback(v_operation,'auth_fallback_qa','instruction_qa','pay_fallback_qa',5000,'pix',v_expiry);
  if v_result is distinct from 'ready' or not exists(select 1 from public.installments where id=v_item
    and provider_charge_id='asaas:sandbox:pay_fallback_qa' and pix_copy_paste='pix' and status='overdue') then
    raise exception 'verified Pix for existing charge was not made available: %', v_result;
  end if;
  if (public.reserve_installment_pix(v_item)->>'copyPaste') is distinct from 'pix' then
    raise exception 'the normal installment Pix path did not recover the published code';
  end if;
  v_result := public.attach_automatic_pix_fallback(v_operation,'auth_fallback_qa','instruction_qa','pay_fallback_qa',5000,'pix-later',v_expiry);
  if v_result is distinct from 'ready' or exists(select 1 from public.installments where id=v_item and pix_copy_paste='pix-later') then
    raise exception 'retry replaced the active payment code';
  end if;
  if exists(select 1 from public.carnet_installments_to_issue(current_date,100) where installment_id=v_item) then
    raise exception 'the original charge became eligible for a second collection';
  end if;
end $$;
reset role;

do $$ begin
  if has_function_privilege('authenticated','public.attach_automatic_pix_fallback(uuid,text,text,text,bigint,text,timestamptz)','execute')
    or (select count(*) from public.audit_events where event_type='installment.pix_automatic_fallback')<>1 then
    raise exception 'invalid fallback privileges or redundant audit';
  end if;
end $$;
