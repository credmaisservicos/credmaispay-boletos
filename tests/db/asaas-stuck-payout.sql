-- requires: asaas-charge-recovery.sql
do $$
begin
  perform set_config('qa.payout.stuck',(
    select p.id::text from public.store_payouts p where p.sale_id=current_setting('qa.payments.sale')::uuid and p.source='advance'
  ),true);
  perform set_config('qa.payout.operation',gen_random_uuid()::text,true);
  perform set_config('qa.payout.creator',gen_random_uuid()::text,true);
end;
$$;
update public.store_payouts set status='processing',processing_started_at=now()-interval '2 hours'
where id=current_setting('qa.payout.stuck')::uuid;
insert into public.asaas_operations(id,creator,store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,external_reference,state,created_at,updated_at)
values(current_setting('qa.payout.operation')::uuid,current_setting('qa.payout.creator')::uuid,current_setting('qa.payments.store')::uuid,
  'sandbox','transfer','qa-stuck-payout','repasse-'||current_setting('qa.payout.stuck'),repeat('b',64),
  (select p.amount_cents from public.store_payouts p where p.id=current_setting('qa.payout.stuck')::uuid),'cmp-qa-stuck-payout',
  'uncertain',now()-interval '2 hours',now()-interval '2 hours');

do $$
declare v_snapshot jsonb:=private.stuck_payout_snapshot(current_setting('qa.payout.stuck')::uuid);
begin
  if v_snapshot is null
    or v_snapshot->>'reference' is distinct from 'repasse-'||current_setting('qa.payout.stuck')
    or (v_snapshot->>'started_at')::timestamptz is distinct from now()-interval '2 hours' then
    raise exception 'incorrect seeded payout snapshot: %',v_snapshot;
  end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
do $$
begin
  begin
    perform public.retry_store_payout(current_setting('qa.payout.stuck')::uuid);
    raise exception 'ambiguous transfer returned to send queue before reconciliation';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare
 v_id uuid:=current_setting('qa.payout.stuck')::uuid;
 v_op uuid:=current_setting('qa.payout.operation')::uuid;
 v_creator uuid:=current_setting('qa.payout.creator')::uuid;
 v_actor uuid:=current_setting('qa.asaas.finance')::uuid;
 v_started timestamptz:=now()-interval '2 hours';
begin
  if public.reconcile_stuck_asaas_payout(v_id,v_op,v_creator,v_started,'production',null,'absent',v_actor,'Conferência QA') is distinct from 'changed'
    or public.reconcile_stuck_asaas_payout(v_id,v_op,v_creator,v_started+interval '1 minute','sandbox',null,'absent',v_actor,'Conferência QA') is distinct from 'changed' then
    raise exception 'incorrect environment or stale payout attempt accepted';
  end if;
  if public.reconcile_stuck_asaas_payout(v_id,v_op,v_creator,v_started,'sandbox',null,'absent',v_actor,'Conferência QA') is distinct from 'absent' then
    raise exception 'confirmed absence did not release the payout attempt';
  end if;
end;
$$;
reset role;

do $$
begin
  if not exists(select 1 from public.store_payouts where id=current_setting('qa.payout.stuck')::uuid and status='failed'
    and key_generation=1 and provider_transfer_id is null)
    or not exists(select 1 from public.asaas_operations where id=current_setting('qa.payout.operation')::uuid and state='closed')
    or not exists(select 1 from public.audit_events where event_type='payout.transfer_absence_confirmed'
      and actor_id=current_setting('qa.asaas.finance')::uuid and details->>'payout_id'=current_setting('qa.payout.stuck')) then
    raise exception 'absence must close the old key, increment generation and record the approver';
  end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.asaas.finance'))::text,true);
set local role authenticated;
select public.retry_store_payout(current_setting('qa.payout.stuck')::uuid);
reset role;
do $$
begin
  if not exists(select 1 from public.store_payouts where id=current_setting('qa.payout.stuck')::uuid and status='pending' and key_generation=1) then
    raise exception 'retry generated another key after the absence already advanced the generation';
  end if;
end;
$$;

update public.store_payouts set status='processing',processing_started_at=now()-interval '2 hours'
where id=current_setting('qa.payout.stuck')::uuid;
insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,
  external_reference,state,created_at,updated_at)
values(current_setting('qa.payments.store')::uuid,'sandbox','transfer','qa-stuck-payout-second',
  'repasse-'||current_setting('qa.payout.stuck')||'-r1',repeat('c',64),
  (select p.amount_cents from public.store_payouts p where p.id=current_setting('qa.payout.stuck')::uuid),'cmp-qa-stuck-payout-second','uncertain',
  now()-interval '2 hours',now()-interval '2 hours');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;

do $$
declare
 v_id uuid:=current_setting('qa.payout.stuck')::uuid;
 v_actor uuid:=current_setting('qa.asaas.finance')::uuid;
 v_op public.asaas_operations;
begin
  select * into v_op from public.asaas_operations where operation_key='qa-stuck-payout-second';
  if public.reconcile_stuck_asaas_payout(v_id,v_op.id,v_op.creator,now()-interval '2 hours','sandbox',
    'transfer_confirmed','completed',v_actor,'Vínculo verificado QA') is distinct from 'completed' then
    raise exception 'provider-confirmed transfer not completed';
  end if;
end;
$$;
reset role;
do $$
begin
  if not exists(select 1 from public.store_payouts where id=current_setting('qa.payout.stuck')::uuid
    and status='completed' and provider_transfer_id='asaas:sandbox:transfer_confirmed' and key_generation=1) then
    raise exception 'found transfer did not remain on the same generation';
  end if;
end;
$$;
