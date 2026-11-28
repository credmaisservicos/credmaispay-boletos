-- requires: agreement-boleto-cancellation.sql
select set_config('qa.agreement.cancel',(
  select agreement_id::text from public.installments where id=current_setting('qa.payments.installment')::uuid
),true);
select set_config('qa.agreement.cancel_installment',(
  select id::text from public.agreement_installments where agreement_id=current_setting('qa.agreement.cancel')::uuid
),true);

insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,billing_type,external_reference,customer_id,remote_id,state)
select ai.store_id,'sandbox','charge','agreement-cancel-qa','agreement_installment:'||ai.id,
  repeat('a',64),ai.amount_cents,'BOLETO','cmp-agreement-cancel-qa','cus_agreement_cancel_qa','pay_agreement_cancel_qa','created'
from public.agreement_installments ai where ai.id=current_setting('qa.agreement.cancel_installment')::uuid;
update public.agreement_installments set pix_charge_id='asaas:sandbox:pay_agreement_cancel_qa',
  boleto_url='https://example.invalid/agreement-boleto'
where id=current_setting('qa.agreement.cancel_installment')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
do $$
declare v_agreement uuid:=current_setting('qa.agreement.cancel')::uuid;
begin
  if public.agreement_cancellation_charge_ids(v_agreement) is distinct from array['asaas:sandbox:pay_agreement_cancel_qa'] then
    raise exception 'cancellation must select its exact attached remote charge once';
  end if;
  begin
    perform public.cancel_agreement(v_agreement,'Unverified charge');
    raise exception 'paid-capable agreement was cancelled';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.reconcile_cancelled_agreement_charge(v_agreement,'asaas:sandbox:pay_agreement_cancel_qa');
    raise exception 'authenticated caller could assert a provider cancellation';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_agreement uuid:=current_setting('qa.agreement.cancel')::uuid;
begin
  begin
    perform public.reconcile_cancelled_agreement_charge(v_agreement,'asaas:production:pay_agreement_cancel_qa');
    raise exception 'different environment matched the agreement charge';
  exception when invalid_parameter_value then null; end;
  perform public.reconcile_cancelled_agreement_charge(v_agreement,'asaas:sandbox:pay_agreement_cancel_qa');
  perform public.reconcile_cancelled_agreement_charge(v_agreement,'asaas:sandbox:pay_agreement_cancel_qa');
end;
$$;
reset role;

-- A provider claim created after the first read still prevents restoration of the original installments.
insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,billing_type,external_reference,state)
select ai.store_id,'sandbox','charge','agreement-concurrent-qa','agreement_installment:'||ai.id,
  repeat('b',64),ai.amount_cents,'PIX','cmp-agreement-concurrent-qa','creating'
from public.agreement_installments ai where ai.id=current_setting('qa.agreement.cancel_installment')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.cancel_agreement(current_setting('qa.agreement.cancel')::uuid,'Uncertain replacement');
    raise exception 'cancelled during replacement';
  exception when invalid_parameter_value then null; end;
end;
$$;
reset role;
update public.asaas_operations set state='rejected' where operation_key='agreement-concurrent-qa';

set local role authenticated;
select public.cancel_agreement(current_setting('qa.agreement.cancel')::uuid,'Confirmed cancellation');
reset role;
do $$
declare v_agreement uuid:=current_setting('qa.agreement.cancel')::uuid;
begin
  if not exists(select 1 from public.agreements where id=v_agreement and status='cancelled')
    or not exists(select 1 from public.installments where id=current_setting('qa.payments.installment')::uuid
      and status<>'cancelled' and agreement_id is null)
    or not exists(select 1 from public.agreement_installments where agreement_id=v_agreement
      and status='cancelled' and pix_charge_id is null and boleto_url is null)
    or not exists(select 1 from public.asaas_operations where operation_key='agreement-cancel-qa' and state='closed')
    or not exists(select 1 from public.audit_events where event_type='agreement.cancelled' and details->>'agreement_id'=v_agreement::text)
  then raise exception 'cancellation failed to restore original installments and preserve the closure evidence'; end if;
  begin
    update public.asaas_operations set state='creating' where operation_key='agreement-concurrent-qa';
    raise exception 'worker could create a new charge after agreement cancellation';
  exception when invalid_parameter_value then null; end;
end;
$$;

