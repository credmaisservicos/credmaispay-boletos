-- requires: payment-method-exclusivity.sql
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
declare
  v_sale uuid := current_setting('qa.payments.sale')::uuid;
  v_store uuid := current_setting('qa.payments.store')::uuid;
  v_first uuid := current_setting('qa.payments.installment')::uuid;
  v_second uuid := current_setting('qa.payments.installment2')::uuid;
  v_amount bigint := current_setting('qa.payments.payoff_amount')::bigint;
  v_result jsonb;
  v_claim uuid;
  v_denied boolean := false;
begin
  update public.agreements set status='cancelled' where sale_id=v_sale;
  update public.customer_requests set status='closed' where sale_id=v_sale and status='open';
  update public.sales set entry_cents=0,entry_charge_id=null where id=v_sale;
  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
    where sale_id=v_sale;
  update public.installments set boleto_url='https://example.invalid/manual' where id=v_first;
  if public.reserve_sale_payoff(v_sale,v_amount)->>'unavailable' is distinct from 'true'
    or public.reserve_installment_bundle(v_sale, array[1,2])->>'unavailable' is distinct from 'true' then
    raise exception 'manual boleto became replaceable';
  end if;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
    amount_cents,billing_type,external_reference,remote_id,state)
  values
    (v_store,'sandbox','charge','consolidated-boleto-1','installment:'||v_first,repeat('a',64),5000,'BOLETO','cmp-consolidated-1','pay_consolidated_1','created'),
    (v_store,'sandbox','charge','consolidated-boleto-2','installment:'||v_second,repeat('b',64),5000,'BOLETO','cmp-consolidated-2','pay_consolidated_2','created');
  update public.installments set provider_charge_id='asaas:sandbox:pay_consolidated_'||installment_number,
    boleto_url='https://example.invalid/asaas',digitable_line='12345678901234567890' where sale_id=v_sale;

  v_result:=public.reserve_sale_payoff(v_sale,v_amount);
  v_claim:=(v_result->>'reservation_id')::uuid;
  if v_claim is null or jsonb_array_length(v_result->'boleto_charge_ids') is distinct from 2 then
    raise exception 'payoff did not reserve the issued carnet: %',v_result;
  end if;
  begin
    perform public.attach_reserved_sale_payoff_charge(v_sale,v_claim,'asaas:sandbox:pay_unauthorized_pix','pix',now()+interval '1 day',v_amount);
  exception when invalid_parameter_value then v_denied:=true;
  end;
  if not v_denied then raise exception 'payoff attached before boleto reconciliation'; end if;
  perform public.release_sale_payment_creation(v_claim);

  v_result:=public.reserve_installment_bundle(v_sale,array[1,2]);
  v_claim:=(v_result->>'reservation_id')::uuid;
  if v_claim is null or jsonb_array_length(v_result->'boleto_charge_ids') is distinct from 2 then
    raise exception 'bundle did not reserve the issued carnet: %',v_result;
  end if;
  v_denied:=false;
  begin
    perform public.claim_asaas_operation(v_store,'production','charge','consolidated-concurrent-pix',
      'installment:'||v_first,repeat('c',64),5000,'PIX','cmp-consolidated-concurrent');
  exception when lock_not_available then v_denied:=true;
  end;
  if not v_denied then raise exception 'installment Pix escaped the bundle reservation'; end if;
  v_denied:=false;
  begin
    perform public.attach_reserved_installment_bundle_charge(v_sale,v_claim,array[1,2],
      'asaas:sandbox:pay_unauthorized_bundle','pix',now()+interval '1 day',(v_result->>'amount_cents')::bigint);
  exception when invalid_parameter_value then v_denied:=true;
  end;
  if not v_denied then raise exception 'bundle attached before boleto reconciliation'; end if;
  perform public.reconcile_reserved_installment_boleto(v_claim,'asaas:sandbox:pay_consolidated_1');
  if not exists(select 1 from public.installments where id=v_second and boleto_url is not null)
    or exists(select 1 from public.installments where id=v_first and provider_charge_id is not null) then
    raise exception 'reconciliation modified a boleto outside the confirmation';
  end if;
  perform public.reconcile_reserved_installment_boleto(v_claim,'asaas:sandbox:pay_consolidated_2');
  if exists(select 1 from public.asaas_operations where operation_key like 'consolidated-boleto-%' and state<>'closed') then
    raise exception 'cancelled boleto operations remained active';
  end if;
  perform public.attach_reserved_installment_bundle_charge(v_sale,v_claim,array[1,2],
    'asaas:sandbox:pay_consolidated_bundle','pix',now()+interval '1 day',(v_result->>'amount_cents')::bigint);
end;
$$;
reset role;
