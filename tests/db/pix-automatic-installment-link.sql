-- requires: payment-method-exclusivity.sql
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  v_store uuid := current_setting('qa.payments.store')::uuid;
  v_sale uuid := current_setting('qa.payments.sale')::uuid;
  v_item uuid := current_setting('qa.payments.installment')::uuid;
  v_next uuid := current_setting('qa.payments.installment2')::uuid;
  v_auth uuid;
  v_operation uuid;
  v_queue_before bigint;
begin
  update public.sales set entry_status='paid' where id=v_sale;
  insert into public.pix_automatic_authorizations(sale_id,store_id,environment,remote_id,status,frequency,value_cents,customer_id)
  values(v_sale,v_store,'sandbox','auth_automatic_link_qa','active','MONTHLY',5000,'cus_automatic_link_qa') returning id into v_auth;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,
    external_reference,customer_id,state,updated_at)
  values(v_store,'sandbox','charge','pix-automatico-'||v_item,'installment:'||v_item,repeat('d',64),5000,'PIX',
    'cmp_automatic_link_qa','cus_automatic_link_qa','creating',now()-interval '2 days') returning id into v_operation;
  update public.asaas_operations set state='created',remote_id='pay_automatic_link_qa' where id=v_operation;
  if not exists(select 1 from public.installments where id=v_item and provider_charge_id='asaas:sandbox:pay_automatic_link_qa'
    and boleto_url is null and pix_copy_paste is null) then raise exception 'created automatic debit was not linked'; end if;
  update public.pix_automatic_authorizations set status='cancelled' where id=v_auth;
  if exists(select 1 from public.carnet_installments_to_issue(current_date,100) where installment_id=v_item) then
    raise exception 'cancelling consent made a still active debit eligible for a second charge';
  end if;
  if not exists(select 1 from public.carnet_installments_to_issue(current_date,100) where installment_id=v_next) then
    raise exception 'cancelling consent hid a different installment without active charges';
  end if;
  select item_count into v_queue_before from public.system_health() where check_key='boleto_issuance_pending';
  update public.asaas_operations set state='closed' where id=v_operation;
  if exists(select 1 from public.installments where id=v_item and provider_charge_id is not null) then
    raise exception 'verified closure did not release the debit link';
  end if;
  if not exists(select 1 from public.carnet_installments_to_issue(current_date,100) where installment_id=v_item) then
    raise exception 'verified closure did not release issuance';
  end if;
  if (select item_count from public.system_health() where check_key='boleto_issuance_pending') is distinct from v_queue_before+1 then
    raise exception 'boleto health count diverged from the worker';
  end if;
end $$;
reset role;
do $$
begin
  if has_table_privilege('authenticated','private.carnet_boleto_candidates','SELECT')
    or has_table_privilege('authenticated','private.agreement_boleto_candidates','SELECT') then
    raise exception 'private issuance candidates exposed to API accounts';
  end if;
end $$;
