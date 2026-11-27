-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_other_store uuid:=gen_random_uuid();
  v_other_owner uuid:=gen_random_uuid();
  v_payout public.store_payouts;
  v_operation uuid:=gen_random_uuid();
  v_batch uuid:=gen_random_uuid();
  v_batch_gross bigint;
  v_reference text;
  v_read jsonb;
  v_e2e text:='E'||repeat('1',31);
begin
  if has_function_privilege('anon','public.store_payout_receipt(uuid)','execute')
    or has_function_privilege('authenticated','public.reconcile_stuck_asaas_payout_with_receipt(uuid,uuid,uuid,timestamptz,text,text,text,uuid,text,text)','execute') then
    raise exception 'receipt scope privilege drift';
  end if;
  insert into auth.users(id,email) values(v_other_owner,v_other_owner||'@example.invalid');
  insert into public.stores(id,name,slug) values(v_other_store,'Outra loja QA','receipt-other-'||v_other_store);
  insert into public.user_memberships(user_id,store_id,role) values(v_other_owner,v_other_store,'store_admin');
  update public.sales set entry_cents=0 where id=v_sale;
  perform private.create_sale_advance(v_sale);
  select * into strict v_payout from public.store_payouts where sale_id=v_sale and source='advance' and status<>'cancelled';
  v_reference:='repasse-'||v_payout.id;

  update public.store_payouts set status='completed',completed_at=now(),provider_transfer_id='asaas:sandbox:transfer_qa'
    where id=v_payout.id;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  if public.store_payout_receipt(v_payout.id) is not null or exists(select 1 from public.store_payout_receipt_ids(array[v_payout.id])) then
    raise exception 'an untracked reference was offered as a confirmed receipt';
  end if;
  reset role;

  insert into public.asaas_operations(id,store_id,environment,kind,operation_key,target_reference,external_reference,request_hash,amount_cents,remote_id,state)
  values(v_operation,v_store,'sandbox','transfer',v_reference,v_reference,'qa-receipt-single',repeat('a',64),v_payout.amount_cents+1,'transfer_qa','created');
  set local role authenticated;
  if public.store_payout_receipt(v_payout.id) is not null then raise exception 'a mismatched amount vouched for a receipt'; end if;
  reset role;
  update public.asaas_operations set amount_cents=v_payout.amount_cents where id=v_operation;
  set local role authenticated;
  v_read:=public.store_payout_receipt(v_payout.id);
  if v_read->>'payout_id' is distinct from v_payout.id::text or v_read->>'amount_cents' is distinct from v_payout.amount_cents::text
    or v_read->>'transfer_id' is distinct from 'transfer_qa' or v_read->>'pix_end_to_end_id' is not null
    or not exists(select 1 from public.store_payout_receipt_ids(array[v_payout.id])) then
    raise exception 'the historical matched transfer could not produce its exact receipt or invented a Pix identifier: %',v_read;
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other_owner,'aal','aal2')::text,true);
  if public.store_payout_receipt(v_payout.id) is not null or exists(select 1 from public.store_payout_receipt_ids(array[v_payout.id])) then
    raise exception 'another store could see the payout receipt';
  end if;
  reset role;

  update public.asaas_operations set pix_end_to_end_id=v_e2e where id=v_operation;
  begin
    update public.asaas_operations set pix_end_to_end_id='E'||repeat('2',31) where id=v_operation;
    raise exception 'confirmed Pix identifier changed';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  if public.store_payout_receipt(v_payout.id)->>'pix_end_to_end_id' is distinct from v_e2e then
    raise exception 'the provider Pix identifier was lost';
  end if;
  reset role;

  v_batch_gross:=v_payout.amount_cents+120;
  insert into public.store_payout_batches(id,store_id,batch_date,amount_cents,payout_count,status,provider_transfer_id,completed_at)
  values(v_batch,v_store,current_date,v_batch_gross,2,'completed','asaas:sandbox:transfer_group_qa',now());
  update public.store_payouts set batch_id=v_batch,provider_transfer_id=null where id=v_payout.id;
  v_reference:='repasse-lote-'||v_batch;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,external_reference,request_hash,amount_cents,remote_id,state)
  values(v_store,'sandbox','transfer',v_reference,v_reference,'qa-receipt-batch',repeat('b',64),v_batch_gross,'transfer_group_qa','created');
  set local role authenticated;
  v_read:=public.store_payout_receipt(v_payout.id);
  if v_read->>'amount_cents' is distinct from v_payout.amount_cents::text or v_read->>'batch_amount_cents' is distinct from v_batch_gross::text
    or v_read->>'transfer_id' is distinct from 'transfer_group_qa' or v_read->>'pix_end_to_end_id' is not null then
    raise exception 'the grouped receipt conflated the individual advance, earlier transfer and batch amount: %',v_read;
  end if;
  reset role;
  if (select count(*) from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='payout.receipt_accessed'
    and details->>'payout_id'=v_payout.id::text)<>3 then raise exception 'receipt access audit recorded unverified or missing access'; end if;
end;
$$;
