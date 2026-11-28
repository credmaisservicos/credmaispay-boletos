-- requires: payment-method-exclusivity.sql
reset role;
do $$
declare
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_payout public.store_payouts;
  v_count integer;
begin
  select * into strict v_payout from public.store_payouts where sale_id=v_sale and source='advance';
  if v_payout.eligible_at is distinct from now()+interval '24 hours' then
    raise exception 'advance must wait 24 hours after acceptance';
  end if;
  update public.stores set active=true,person_type='pf',owner_cpf='19100000146',
    payout_method='pix',payout_pix_key_type='CPF',payout_destination='19100000146' where id=v_store;
  update public.sales set entry_cents=0,entry_status='not_required' where id=v_sale;
  update public.platform_settings set payout_auto_limit_cents=20000,payout_daily_batch=true where singleton;
  update public.store_payouts set status='pending',approved_at=now() where id=v_payout.id;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  if exists(select 1 from public.claim_store_payouts(10) where payout_id=v_payout.id)
    or exists(select 1 from public.claim_store_payout_batches(10) where store_id=v_store) then
    raise exception 'manual advance or batch was claimed ahead of its schedule';
  end if;

  update public.platform_settings set payout_daily_batch=false where singleton;
  update public.store_payouts set status='awaiting_approval',approved_at=null,eligible_at=now() where id=v_payout.id;
  if exists(select 1 from public.claim_automatic_store_advances(20000,now())) then
    raise exception 'automatic advance approved a destination changed since creation';
  end if;
  update private.advance_destination_snapshots snap
    set destination_sha256=encode(extensions.digest(private.store_advance_snapshot(v_sale,s)::text,'sha256'),'hex')
    from public.stores s where s.id=v_store and snap.payout_id=v_payout.id;
  update public.platform_settings set dual_approval_limit_cents=1 where singleton;
  if exists(select 1 from public.claim_automatic_store_advances(20000,now())) then
    raise exception 'automatic advance bypassed second approval';
  end if;
  update public.platform_settings set dual_approval_limit_cents=null where singleton;
  update public.sales set entry_cents=1000,entry_status='paid',entry_charge_id='asaas:sandbox:pay_advance_refund'
  where id=v_sale;
  insert into public.provider_webhook_events(provider,event_id,charge_id,outcome,asaas_refunded_cents)
  values('asaas','qa_advance_refund','asaas:sandbox:pay_advance_refund','asaas:PAYMENT_REFUNDED',1000);
  if exists(select 1 from public.claim_automatic_store_advances(20000,now())) then
    raise exception 'automatic advance paid a sale whose entry was refunded';
  end if;
  update public.sales set entry_cents=0,entry_status='not_required',entry_charge_id=null where id=v_sale;

  if exists(select 1 from public.claim_automatic_store_advances(v_payout.amount_cents-1,now()))
    or not exists(select 1 from public.claim_automatic_store_advances(v_payout.amount_cents,now()) where payout_id=v_payout.id) then
    raise exception 'automatic advance did not respect available balance';
  end if;
  select count(*) into v_count from public.claim_store_payout_batches(10) where store_id=v_store;
  if v_count<>0 or exists(select 1 from public.claim_store_payouts(10) where payout_id=v_payout.id) then
    raise exception 'claimed automatic advance became available in a second queue';
  end if;
  update public.store_payouts set status='failed' where id=v_payout.id;
  update public.store_payouts set status='pending',key_generation=1 where id=v_payout.id;
  if not exists(select 1 from public.store_payouts where id=v_payout.id and status='awaiting_approval' and approved_at is null) then
    raise exception 'retry after definite failure must return to manual approval';
  end if;

end;
$$;

do $$
begin
  if has_function_privilege('authenticated','public.claim_automatic_store_advances(bigint,timestamptz)','execute')
    or has_function_privilege('anon','public.set_payout_auto_limit(bigint)','execute')
    or has_table_privilege('authenticated','private.advance_destination_snapshots','select') then
    raise exception 'automatic approval permissions are too broad';
  end if;
end;
$$;
