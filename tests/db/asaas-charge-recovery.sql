-- requires: payment-method-exclusivity.sql
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  v_store uuid := current_setting('qa.payments.store')::uuid;
  v_target uuid := current_setting('qa.payments.installment')::uuid;
  v_op uuid;
  v_creator uuid;
  v_new_creator uuid := gen_random_uuid();
begin
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
    amount_cents,billing_type,external_reference,customer_id,state,created_at,updated_at)
  values(v_store,'sandbox','charge','manual-recovery-qa','installment:'||v_target,repeat('e',64),
    5000,'BOLETO','cmp-uncertain-qa','cus_qa','uncertain',now()-interval '3 hours',now()-interval '3 hours')
  returning id,creator into v_op,v_creator;
  perform set_config('qa.asaas.recovery',v_op::text,true);
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'production',null,null) is distinct from 'changed' then
    raise exception 'wrong environment accepted';
  end if;
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) is distinct from 'checked'
    or public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) is distinct from 'waiting' then
    raise exception 'one or concurrent empty lookups cleared the charge';
  end if;
  update public.asaas_operations set result=result || jsonb_build_object('recovery_first_empty_at',now()-interval '31 minutes') where id=v_op;
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) is distinct from 'rejected' then
    raise exception 'an eligible second empty lookup did not reject the charge';
  end if;
  if not exists(select 1 from public.asaas_operations where id=v_op and state='rejected' and remote_id is null) then
    raise exception 'rejection did not release the operation';
  end if;
  update public.asaas_operations set state='uncertain',creator=v_new_creator,updated_at=now() where id=v_op;
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) is distinct from 'changed'
    or public.reconcile_uncertain_asaas_charge(v_op,v_new_creator,'sandbox',null,null) is distinct from 'waiting' then
    raise exception 'previous generation or fresh operation released';
  end if;
  if public.reconcile_uncertain_asaas_charge(v_op,v_new_creator,'sandbox','pay_recovered_qa',null) is distinct from 'linked' then
    raise exception 'a verified remote charge was not linked';
  end if;
end;
$$;
reset role;

select set_config('qa.asaas.finance',gen_random_uuid()::text,true);
insert into auth.users(id,email) values(current_setting('qa.asaas.finance')::uuid,'finance-recovery-qa@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.asaas.finance')::uuid,'operator','finance');

insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,billing_type,external_reference,state)
values(current_setting('qa.payments.store')::uuid,'sandbox','charge','visible-recovery-qa',
  'installment:'||current_setting('qa.payments.installment2'),repeat('f',64),5000,'BOLETO','cmp-visible-recovery-qa','uncertain');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
do $$
begin
  if public.operator_reconciliation_page('asaas_operation_uncertain',1)->>'count' is distinct from '1'
    or not exists(select 1 from public.operator_reconciliation_summary()
      where kind='asaas_operation_uncertain' and item_count=1) then
    raise exception 'uncertain charge missing from the reconciliation inbox';
  end if;
end;
$$;
reset role;

do $$
begin
  if not exists(select 1 from public.bank_charge_history where charge_id='asaas:sandbox:pay_recovered_qa'
    and target_id=current_setting('qa.payments.installment')::uuid) then
    raise exception 'recovered charge omitted from webhook reconciliation history';
  end if;
  if not exists(select 1 from public.audit_events
    where event_type='asaas.charge_missing_confirmed' and details->>'operation_id'=current_setting('qa.asaas.recovery')) then
    raise exception 'rejection has no audit event';
  end if;
  if has_function_privilege('authenticated','public.reconcile_uncertain_asaas_charge(uuid,uuid,text,text,uuid)','EXECUTE') then
    raise exception 'client role can attest provider lookup results directly';
  end if;
end;
$$;
