-- requires: store-network-access.sql
select set_config('qa.fees.root', gen_random_uuid()::text, true);
select set_config('qa.fees.branch', gen_random_uuid()::text, true);
select set_config('qa.fees.third', gen_random_uuid()::text, true);
select set_config('qa.fees.foreign', gen_random_uuid()::text, true);
select set_config('qa.fees.individual', gen_random_uuid()::text, true);
select set_config('qa.fees.provider_individual', gen_random_uuid()::text, true);
select set_config('qa.fees.retry', gen_random_uuid()::text, true);

insert into public.store_fees(id,store_id,kind,reference_month,due_on,amount_cents,charge_requested_at)
select id::uuid,store_id::uuid,'monthly',month::date,month::date,cents,requested
from (values
  (current_setting('qa.fees.root'),current_setting('qa.net.root'),'2040-01-01',10050,null::timestamptz),
  (current_setting('qa.fees.branch'),current_setting('qa.net.branch'),'2040-01-01',20050,null::timestamptz),
  (current_setting('qa.fees.third'),current_setting('qa.net.branch'),'2040-02-01',3500,null::timestamptz),
  (current_setting('qa.fees.foreign'),current_setting('qa.net.other'),'2040-01-01',9000,null::timestamptz),
  (current_setting('qa.fees.individual'),current_setting('qa.net.branch'),'2040-03-01',7000,now()),
  (current_setting('qa.fees.provider_individual'),current_setting('qa.net.branch'),'2040-04-01',5000,null::timestamptz),
  (current_setting('qa.fees.retry'),current_setting('qa.net.root'),'2040-02-01',4200,null::timestamptz)
) fees(id,store_id,month,cents,requested);

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select (public.claim_asaas_operation(current_setting('qa.net.branch')::uuid,'sandbox','charge','qa-single-fee-control',
  'fee:' || current_setting('qa.fees.provider_individual'),repeat('b',64),5000,'BOLETO','cmp_qa_single_fee_control')->>'id') is not null;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.operator'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select public.set_store_network_admin(current_setting('qa.net.root')::uuid,current_setting('qa.net.owner')::uuid);
reset role;
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values (gen_random_uuid(), current_setting('qa.net.owner')::uuid, 'verified', 'totp', now(), now());

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.reserve_store_fee_batch(array[current_setting('qa.fees.root')::uuid,current_setting('qa.fees.branch')::uuid]);
    raise exception 'matrix administrator reserved without recent verification';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object(
  'sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint))
)::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
set local role authenticated;
do $$
begin
  if public.store_network_fee_pix_access() then raise exception 'grouped payments default is enabled'; end if;
  begin
    perform public.reserve_store_fee_batch(array[current_setting('qa.fees.root')::uuid,current_setting('qa.fees.branch')::uuid]);
    raise exception 'new grouped payment reserved with rollout off';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
update public.feature_flags set state='pilot' where key='network_fee_pix';
insert into public.feature_flag_stores(flag_key,store_id) values('network_fee_pix',current_setting('qa.net.root')::uuid);
set local role authenticated;
do $$
declare
  v_matrix_fee uuid := current_setting('qa.fees.root')::uuid;
  v_branch_fee uuid := current_setting('qa.fees.branch')::uuid;
  v_third_fee uuid := current_setting('qa.fees.third')::uuid;
  v_result jsonb;
begin
  begin
    perform public.reserve_store_fee_batch(array[v_matrix_fee,current_setting('qa.fees.foreign')::uuid]);
    raise exception 'grouped payment included another network';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.reserve_store_fee_batch(array[v_matrix_fee,current_setting('qa.fees.individual')::uuid]);
    raise exception 'grouped payment accepted an individual issue already requested';
  exception when invalid_parameter_value then null;
  end;
  if not public.store_network_fee_pix_access() or (public.store_network_fee_pix_page(1)->>'fee_count')::integer <> 4 then
    raise exception 'matrix pilot or fee eligibility is incorrect';
  end if;
  begin
    perform public.reserve_store_fee_batch(array[v_matrix_fee,current_setting('qa.fees.provider_individual')::uuid]);
    raise exception 'grouped payment accepted an individual provider operation that was not attached';
  exception when invalid_parameter_value then null;
  end;
  v_result := public.reserve_store_fee_batch(array[v_matrix_fee,v_branch_fee]);
  perform set_config('qa.fees.batch',v_result->>'id',true);
  if v_result->>'state' <> 'reserved' or v_result->>'amount_cents' <> '30100' or
    v_result->>'fee_count' <> '2' or v_result->>'copy_paste' is not null or
    v_result is distinct from public.reserve_store_fee_batch(array[v_branch_fee,v_matrix_fee]) then
    raise exception 'reservation was incomplete or was not reused for an identical list';
  end if;

  begin
    perform public.reserve_store_fee_batch(array[v_branch_fee,v_third_fee]);
    raise exception 'overlapping grouped payment succeeded';
  exception when lock_not_available then null;
  end;
  begin
    perform public.reserve_store_fee_charge(v_branch_fee,20050,null);
    raise exception 'an individual charge was reserved for a grouped fee';
  exception when lock_not_available then null;
  end;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from private.store_fee_batches where root_store_id=current_setting('qa.net.root')::uuid) <> 1
    or (select count(*) from public.audit_events where store_id=current_setting('qa.net.root')::uuid
      and event_type='fee.batch_reserved') <> 1 then
    raise exception 'the replay created a second batch or audit entry';
  end if;
  begin
    update public.store_fees set amount_cents=1 where id=current_setting('qa.fees.branch')::uuid;
    raise exception 'amount changed while a grouped payment was reserved';
  exception when lock_not_available then null;
  end;
end;
$$;

-- Model a payment arriving for a previously cancelled legacy title.
select private.remember_bank_charge('asaas:sandbox:pay_qa_legacy_fee','fee',
  current_setting('qa.fees.branch')::uuid,current_setting('qa.net.branch')::uuid,20050,null);

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  v_id uuid := current_setting('qa.fees.batch')::uuid;
  v_root uuid := current_setting('qa.net.root')::uuid;
  v_reference text := 'fee_batch:' || v_id;
  v_charge text := 'asaas:sandbox:pay_qa_network_fee_batch';
  v_operation uuid;
  v_result jsonb;
begin
  begin
    perform public.claim_asaas_operation(current_setting('qa.net.branch')::uuid,'sandbox','charge','qa-single-fee-conflict',
      'fee:' || current_setting('qa.fees.branch'),repeat('d',64),20050,'BOLETO','cmp_qa_single_fee_conflict');
    raise exception 'individual boleto claimed while its fee belonged to a group';
  exception when lock_not_available then null;
  end;
  if public.record_provider_payment('asaas','qa-legacy-fee-grouped','asaas:sandbox:pay_qa_legacy_fee',20050,now())
    <> 'fee_settlement_while_grouped' then
    raise exception 'late legacy payment did not reach reconciliation without changing the group';
  end if;
  if (public.charge_payer_context(v_reference)->>'store_id')::uuid is distinct from v_root then
    raise exception 'grouped charge did not use the matrix payer';
  end if;
  begin
    perform public.claim_asaas_operation(v_root,'sandbox','charge','qa-net-fee-wrong',v_reference,repeat('c',64),30101,'PIX','cmp_qa_fee_wrong');
    raise exception 'different amount accepted by provider claim';
  exception when invalid_parameter_value then null;
  end;
  v_operation := (public.claim_asaas_operation(v_root,'sandbox','charge','qa-net-fee-correct',v_reference,
    repeat('a',64),30100,'PIX','cmp_qa_fee_correct')->>'id')::uuid;
  if public.close_store_fee_batch(v_id,null,current_setting('qa.net.owner')::uuid) then
    raise exception 'grouped payment cancelled before confirming issuance';
  end if;
  update public.asaas_operations set remote_id='pay_qa_network_fee_batch', customer_id='cus_qa_network_fee',state='created'
    where id=v_operation;
  perform public.remember_asaas_charge(v_operation);
  v_result := public.attach_store_fee_batch_pix(v_id,v_charge,'fixture-no-payment',now()+interval '1 day');
  if v_result->>'state' <> 'issued' or v_result->>'copy_paste' <> 'fixture-no-payment' then
    raise exception 'grouped payment was not issued';
  end if;
  if public.record_provider_payment('asaas','qa-net-fee-mismatch',v_charge,30101,now()) <> 'amount_mismatch_fee_batch' then
    raise exception 'different settlement amount accepted';
  end if;
  if public.record_provider_payment('asaas','qa-net-fee-settle',v_charge,30100,now()) <> 'fee_paid'
    or public.record_provider_payment('asaas','qa-net-fee-repeat',v_charge,30100,now()) <> 'duplicate' then
    raise exception 'grouped payment or replay was not recorded correctly';
  end if;
  if public.close_store_fee_batch(v_id,v_charge,current_setting('qa.net.owner')::uuid) then
    raise exception 'a paid Pix was allowed to close';
  end if;
end;
$$;
reset role;
do $$
begin
  if not exists (select 1 from private.reconciliation_items() where outcome='amount_mismatch_fee_batch'
    and charge_id='asaas:sandbox:pay_qa_network_fee_batch' and store_id=current_setting('qa.net.root')::uuid) then
    raise exception 'grouped charge discrepancy is missing from reconciliation';
  end if;
  if (select count(*) from public.store_fees where id in (current_setting('qa.fees.root')::uuid,current_setting('qa.fees.branch')::uuid)
    and status='paid' and paid_method='bank' and network_batch_id is null) <> 2
    or (select count(*) from public.audit_events where event_type='fee.paid' and details->>'batch_id'=current_setting('qa.fees.batch')) <> 2 then
    raise exception 'settlement did not update both fees exactly once';
  end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object(
  'sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch from now()))::bigint))
)::text,true);
set local role authenticated;
select set_config('qa.fees.closable',(public.reserve_store_fee_batch(array[
  current_setting('qa.fees.retry')::uuid,current_setting('qa.fees.third')::uuid])->>'id'),true);
reset role;
update public.feature_flags set state='off' where key='network_fee_pix';
set local role authenticated;
do $$
begin
  if not public.store_network_fee_pix_access() or (public.store_network_fee_pix_page(1)->>'enabled')::boolean
    or jsonb_array_length(public.store_network_fee_pix_page(1)->'batches') <> 1 then
    raise exception 'switching off rollout lost an existing grouped payment';
  end if;
end;
$$;
reset role;
update public.feature_flags set state='pilot' where key='network_fee_pix';

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
  v_id uuid := current_setting('qa.fees.closable')::uuid;
  v_operation jsonb;
  v_op uuid;
  v_creator uuid;
begin
  v_operation := public.claim_asaas_operation(current_setting('qa.net.root')::uuid,'sandbox','charge','qa-net-stale-recovery',
    'fee_batch:' || v_id,repeat('e',64),7700,'PIX','cmp_qa_net_stale_recovery');
  v_op := (v_operation->>'id')::uuid;
  v_creator := (v_operation->>'creator')::uuid;
  if exists(select 1 from public.due_uncertain_asaas_charges('sandbox') where id=v_op) then
    raise exception 'a recent group claim was allowed into recovery';
  end if;
  update public.asaas_operations set updated_at=now()-interval '3 hours' where id=v_op;
  if not exists(select 1 from public.due_uncertain_asaas_charges('sandbox') where id=v_op) then
    raise exception 'orphaned group claim was not allowed into recovery';
  end if;
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) <> 'checked'
    or public.close_store_fee_batch(v_id,null,current_setting('qa.net.owner')::uuid) then
    raise exception 'a single remote absence was allowed to release fees';
  end if;
  update public.asaas_operations set result=result || jsonb_build_object('recovery_first_empty_at',now()-interval '31 minutes') where id=v_op;
  if public.reconcile_uncertain_asaas_charge(v_op,v_creator,'sandbox',null,null) <> 'rejected' then
    raise exception 'the second remote absence did not clear the orphaned claim';
  end if;
  if not public.close_store_fee_batch(v_id,null,current_setting('qa.net.owner')::uuid) then
    raise exception 'fees could not be released after the reconciliation';
  end if;
  begin
    perform public.claim_asaas_operation(current_setting('qa.net.root')::uuid,'sandbox','charge','qa-net-stale-recovery',
      'fee_batch:' || v_id,repeat('e',64),7700,'PIX','cmp_qa_net_stale_recovery');
    raise exception 'a provider charge started after close';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;
