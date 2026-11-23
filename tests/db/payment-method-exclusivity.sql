-- Run after all migrations in the isolated Supabase test database; the runner wraps this file in a transaction.
do $$declare k text; begin
  for k in select unnest(array['store','owner','customer','app','sale','installment','installment2','agreement','agreement_item']) loop
    perform set_config('qa.payments.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
select set_config('qa.payments.session',translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_'),true);

insert into auth.users(id,email) values
  (current_setting('qa.payments.owner')::uuid,current_setting('qa.payments.owner')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.payments.store')::uuid,'Payment Guard QA','payment-guard-'||current_setting('qa.payments.store'));
insert into public.user_memberships(user_id,store_id,role)
values(current_setting('qa.payments.owner')::uuid,current_setting('qa.payments.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.payments.customer')::uuid,current_setting('qa.payments.store')::uuid,'Payment Guard QA','19100000146','','',current_setting('qa.payments.owner')::uuid);
insert into public.customer_sessions(cpf,token_hash,expires_at)
values('19100000146',encode(extensions.digest(current_setting('qa.payments.session'),'sha256'),'hex'),now()+interval '1 day');
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.payments.app')::uuid,gen_random_uuid(),current_setting('qa.payments.store')::uuid,current_setting('qa.payments.customer')::uuid,10000,0,2,5000,current_date-30,current_setting('qa.payments.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.payments.sale')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.app')::uuid,10000,0,2,5000,10000,current_setting('qa.payments.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values
  (current_setting('qa.payments.installment')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,1,current_date-30,5000),
  (current_setting('qa.payments.installment2')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,2,current_date-1,5000);
insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
values(current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,1,'Payment Guard QA contract',
  encode(extensions.digest('Payment Guard QA contract','sha256'),'hex'))
on conflict(sale_id) do nothing;
insert into public.agreements(id,store_id,sale_id,status,original_cents,late_charges_cents,discount_cents,total_cents,installment_count,store_share_cents,created_by)
values(current_setting('qa.payments.agreement')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'cancelled',10000,0,0,10000,2,0,current_setting('qa.payments.owner')::uuid);
insert into public.agreement_installments(id,agreement_id,store_id,number,due_on,amount_cents,status)
values(current_setting('qa.payments.agreement_item')::uuid,current_setting('qa.payments.agreement')::uuid,current_setting('qa.payments.store')::uuid,1,current_date+1,5000,'open');
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Payment Guard QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.payments.sale')::uuid and status='pending';
set constraints all immediate;

-- Both installments are overdue, so there is no early discount; reproduce the configured late charges.
select set_config('qa.payments.payoff_amount',(
  select coalesce(sum(i.amount_cents + case when i.due_on < current_date then
    round(i.amount_cents::numeric * s.late_fee_bps / 10000)
      + round(i.amount_cents::numeric * s.late_interest_monthly_bps / 10000 * (current_date-i.due_on) / 30)
    else 0 end),0)::text
  from public.installments i cross join public.platform_settings s
  where i.sale_id=current_setting('qa.payments.sale')::uuid and s.singleton
),true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.payments.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare r jsonb; denied boolean; v_claim uuid; v_proof uuid; v_payoff_amount bigint; v_bundle_amount bigint; begin
  v_payoff_amount:=current_setting('qa.payments.payoff_amount')::bigint;
  update public.installments set boleto_url='https://example.invalid/manual',digitable_line='12345678901234567890'
  where id=current_setting('qa.payments.installment')::uuid;
  r:=public.complete_installment_pix('installment',current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'Pix was offered after a manual boleto'; end if;
  denied:=false;
  begin
    perform public.attach_sale_payoff_charge(current_setting('qa.payments.sale')::uuid,'manual-blocker','pix',now()+interval '1 day',10000);
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'payoff was attached while a manual boleto exists'; end if;

  update public.installments set boleto_url=null,digitable_line=null
  where id=current_setting('qa.payments.installment')::uuid;
  update public.sales set entry_cents=1000,entry_status='pending',entry_charge_method='customer_pix',entry_charge_id='entry-manual-blocker',
    entry_pix_copy_paste='entry-pix-blocker',entry_charge_expires_at=now()+interval '1 day'
  where id=current_setting('qa.payments.sale')::uuid;
  update public.sales set entry_cents=0,entry_charge_id=null,entry_pix_copy_paste=null,entry_charge_expires_at=null
  where id=current_setting('qa.payments.sale')::uuid;
  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  update public.agreement_installments set boleto_url='https://example.invalid/agreement-manual'
  where id=current_setting('qa.payments.agreement_item')::uuid;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  if r->>'error' is distinct from 'unsupported_charge' then raise exception 'proof request did not reject an untracked agreement boleto'; end if;
  update public.agreement_installments set boleto_url=null where id=current_setting('qa.payments.agreement_item')::uuid;
  update public.agreements set status='cancelled' where id=current_setting('qa.payments.agreement')::uuid;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'payment proof reservation was not created'; end if;
  insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
  values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste')
  returning id into v_proof;
  if v_proof is null then raise exception 'receipt request blocked by an existing charge'; end if;
  update public.customer_requests set status='closed' where id=v_proof;
  perform public.release_sale_payment_creation(v_claim);
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'individual Pix reservation was not created'; end if;
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'payoff was not blocked by an installment Pix reservation'; end if;
  perform public.release_sale_payment_creation(v_claim);

  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'payoff reservation was not created'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'individual Pix was not blocked by a payoff reservation'; end if;
  perform public.release_sale_payment_creation(v_claim);

  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'Asaas boleto reservation was not created'; end if;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'proof request was accepted during payment creation'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'individual Pix was not blocked by a boleto reservation'; end if;
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'payoff was not blocked by a boleto reservation'; end if;
  perform public.release_sale_payment_creation(v_claim);

  r:=public.reserve_installment_bundle(current_setting('qa.payments.sale')::uuid,array[1,2]);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'bundle reservation was not created'; end if;
  v_bundle_amount:=(r->>'amount_cents')::bigint;
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'bundle reservation did not block payoff creation'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'bundle reservation did not block individual Pix creation'; end if;
  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment2')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'bundle reservation did not block boleto creation'; end if;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  if not coalesce((r->>'busy')::boolean,false) then raise exception 'proof request was accepted during bundle creation'; end if;
  perform public.attach_reserved_installment_bundle_charge(current_setting('qa.payments.sale')::uuid,v_claim,array[1,2],
    'bundle-test-charge','bundle-test-pix',now()+interval '1 day',v_bundle_amount);
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block payoff'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block individual Pix'; end if;
  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment2')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block selected boleto'; end if;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  if not coalesce((r->>'busy')::boolean,false) and r->>'error' is distinct from 'unsupported_charge' then
    raise exception 'proof request was accepted while bundle Pix was active';
  end if;
  update public.installment_bundles set status='replaced' where sale_id=current_setting('qa.payments.sale')::uuid and charge_id='bundle-test-charge';

  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'proof reservation was not created for active-charge cancellation'; end if;
  insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
  values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste')
  returning id into v_proof;
  perform public.release_sale_payment_creation(v_claim);
  update public.sales set entry_cents=1000 where id=current_setting('qa.payments.sale')::uuid;
  denied:=false;
  begin
    r:=public.reserve_entry_payment(current_setting('qa.payments.sale')::uuid,'customer_pix');
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied or exists(select 1 from public.sale_payment_creations where sale_id=current_setting('qa.payments.sale')::uuid and kind='entry') then
    raise exception 'entry charge reservation was allowed during proof review';
  end if;
  denied:=false;
  begin
    update public.installments set boleto_url='https://example.invalid/during-proof'
    where id=current_setting('qa.payments.installment')::uuid;
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'installment charge was attached during proof review'; end if;
  denied:=false;
  begin
    update public.agreement_installments set pix_charge_id='agreement-during-proof',pix_copy_paste='agreement-pix',pix_expires_at=now()+interval '1 day'
    where id=current_setting('qa.payments.agreement_item')::uuid;
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'agreement Pix was attached during proof review'; end if;
  r:=public.reserve_manual_payment_writeoff('installment',current_setting('qa.payments.installment')::uuid,current_date,5000);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'manual payment review could not be resolved'; end if;
  perform public.release_sale_payment_creation(v_claim);
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'individual Pix was offered during proof review'; end if;
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'payoff was offered during proof review'; end if;
  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'boleto was offered during proof review'; end if;
  r:=public.reserve_installment_bundle(current_setting('qa.payments.sale')::uuid,array[1,2]);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'bundle Pix was offered during proof review'; end if;
  r:=public.reserve_customer_payment_proof(current_setting('qa.payments.session'),current_setting('qa.payments.sale')::uuid);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'payment proof could not be reserved before closing the request'; end if;
  update public.customer_requests set status='closed' where id=v_proof;
  perform public.release_sale_payment_creation(v_claim);
  update public.sales set entry_cents=0 where id=current_setting('qa.payments.sale')::uuid;

  delete from public.sale_payoffs where sale_id=current_setting('qa.payments.sale')::uuid;
  update public.installments set boleto_url=null,digitable_line=null,provider_charge_id='asaas:production:pay_pix1',
    pix_copy_paste='pix-active',pix_expires_at=now()+interval '1 day'
  where id=current_setting('qa.payments.installment')::uuid;
  denied:=false;
  begin
    perform public.attach_sale_payoff_charge(current_setting('qa.payments.sale')::uuid,'pix-blocker','pix',now()+interval '1 day',10000);
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'payoff was attached while an installment Pix is active'; end if;

  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null
  where id=current_setting('qa.payments.installment')::uuid;
  insert into public.sale_payoffs(store_id,sale_id,original_cents,discount_cents,amount_cents,installment_ids,items,charge_id,pix_copy_paste,charge_expires_at)
  values(current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,10000,0,10000,
    array[current_setting('qa.payments.installment')::uuid],'[]'::jsonb,'payoff-active','pix-active',now()+interval '1 day');
  r:=public.complete_installment_pix('installment',current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'individual Pix was offered while payoff Pix is active'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'individual Pix reservation was offered while payoff Pix is active'; end if;
  if exists(select 1 from public.sale_payment_creations where sale_id=current_setting('qa.payments.sale')::uuid) then
    raise exception 'individual Pix claim was created while payoff Pix is active';
  end if;
  r:=public.reserve_installment_bundle(current_setting('qa.payments.sale')::uuid,array[1,2]);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'bundle Pix was offered while payoff Pix is active'; end if;

  update public.sale_payoffs set charge_id='asaas:production:pay_payoff_active'
    where sale_id=current_setting('qa.payments.sale')::uuid and status='open';
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference,remote_id,state)
  values(current_setting('qa.payments.store')::uuid,'sandbox','charge','pix-auto-test-key','installment:'||current_setting('qa.payments.installment'),
    repeat('a',64),5000,'PIX','cmp-pix-auto-test','pay_pix_auto_test','created');
  r:=public.reserve_manual_payment_writeoff('installment',current_setting('qa.payments.installment')::uuid,current_date,null);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'manual write-off was not reserved against an active payoff'; end if;
  if not coalesce((r->'charge_ids') ? 'asaas:production:pay_payoff_active',false) then
    raise exception 'manual write-off did not return the active payoff for provider cancellation';
  end if;
  if not coalesce((r->'charge_ids') ? 'asaas:sandbox:pay_pix_auto_test',false) then
    raise exception 'manual write-off did not return the outstanding Pix Automatic instruction';
  end if;
  denied:=false;
  begin
    perform public.claim_asaas_operation(current_setting('qa.payments.store')::uuid,'sandbox','charge','pix-auto-test-key-2',
      'installment:'||current_setting('qa.payments.installment'),repeat('b',64),5000,'PIX','cmp-pix-auto-test-2');
  exception when lock_not_available then denied:=true;
  end;
  if not denied then raise exception 'Pix Automatic charge claim was allowed during manual write-off'; end if;
  perform public.reconcile_manual_payment_writeoff_cancellations(v_claim,
    array['asaas:production:pay_payoff_active','asaas:sandbox:pay_pix_auto_test'],array[]::uuid[]);
  if exists(select 1 from public.asaas_operations where target_reference='installment:'||current_setting('qa.payments.installment') and state<>'closed') then
    raise exception 'manual write-off did not close the cancelled Asaas operation';
  end if;
  if exists(select 1 from public.sale_payoffs where sale_id=current_setting('qa.payments.sale')::uuid and status='open') then
    raise exception 'manual write-off left the payoff open after invalidating its charge';
  end if;
  perform public.release_sale_payment_creation(v_claim);
end$$;
reset role;

-- Entry write-off must wait for unresolved Asaas creation and cancel any persisted charge before settling.
set local role service_role;
do $$declare r jsonb; v_claim uuid; v_sale uuid := current_setting('qa.payments.sale')::uuid; begin
  update public.sales set entry_cents=5000,entry_status='pending',entry_charge_id=null,entry_charge_expires_at=null where id=v_sale;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference,state)
  values(current_setting('qa.payments.store')::uuid,'sandbox','charge','entry-writeoff-inflight-key','entry:'||v_sale::text,
    repeat('d',64),5000,'PIX','cmp-entry-writeoff-inflight','creating');
  r:=public.reserve_manual_payment_writeoff('entry',v_sale,current_date,null);
  if not coalesce((r->>'busy')::boolean,false) or exists(select 1 from public.sale_payment_creations where sale_id=v_sale and kind='manual_writeoff') then
    raise exception 'entry write-off proceeded during unresolved Asaas creation';
  end if;

  update public.asaas_operations set state='closed' where operation_key='entry-writeoff-inflight-key';
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference,remote_id,state)
  values(current_setting('qa.payments.store')::uuid,'sandbox','charge','entry-writeoff-created-key','entry:'||v_sale::text,
    repeat('e',64),5000,'PIX','cmp-entry-writeoff-created','pay_entry_writeoff','created');
  r:=public.reserve_manual_payment_writeoff('entry',v_sale,current_date,null);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null or not coalesce((r->'charge_ids') ? 'asaas:sandbox:pay_entry_writeoff',false) then
    raise exception 'entry write-off did not return its tracked Asaas charge for cancellation';
  end if;
  perform public.reconcile_manual_payment_writeoff_cancellations(v_claim,
    array['asaas:sandbox:pay_entry_writeoff'],array[]::uuid[]);
  if exists(select 1 from public.asaas_operations where remote_id='pay_entry_writeoff' and state<>'closed') then
    raise exception 'entry write-off left the Asaas operation open';
  end if;
  perform public.release_sale_payment_creation(v_claim);
end$$;
reset role;

-- Manual write-offs enforce the fee ceiling and never clear an untracked external agreement boleto.
set local role service_role;
do $$declare r jsonb; denied boolean := false; v_claim uuid; begin
  begin
    perform public.reserve_manual_payment_writeoff('installment',current_setting('qa.payments.installment')::uuid,current_date,15000);
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'manual installment accepted more than the scheduled late charges'; end if;

  update public.agreements set status='active' where id=current_setting('qa.payments.agreement')::uuid;
  update public.agreement_installments set boleto_url='https://example.invalid/manual-agreement',pix_charge_id=null
    where id=current_setting('qa.payments.agreement_item')::uuid;
  denied:=false;
  begin perform public.reserve_manual_payment_writeoff('agreement_installment',current_setting('qa.payments.agreement_item')::uuid,current_date,5000);
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'manual agreement boleto was cleared without a tracked provider charge'; end if;

  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference,remote_id,state)
  values(current_setting('qa.payments.store')::uuid,'production','charge','agreement-writeoff-test-key',
    'agreement_installment:'||current_setting('qa.payments.agreement_item'),repeat('c',64),5000,'BOLETO','cmp-agreement-writeoff-test','pay_agreement_writeoff','created');
  update public.agreement_installments set boleto_url='https://asaas.example.invalid/charge',pix_charge_id='asaas:production:pay_agreement_writeoff'
    where id=current_setting('qa.payments.agreement_item')::uuid;
  r:=public.reserve_manual_payment_writeoff('agreement_installment',current_setting('qa.payments.agreement_item')::uuid,current_date,5000);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null or not coalesce((r->'charge_ids') ? 'asaas:production:pay_agreement_writeoff',false) then
    raise exception 'agreement write-off did not claim and return its Asaas charge';
  end if;
  perform public.reconcile_manual_payment_writeoff_cancellations(v_claim,
    array['asaas:production:pay_agreement_writeoff'],array[]::uuid[]);
  if exists(select 1 from public.agreement_installments where id=current_setting('qa.payments.agreement_item')::uuid and (boleto_url is not null or pix_charge_id is not null)) then
    raise exception 'agreement write-off left a provider code active';
  end if;
  if exists(select 1 from public.asaas_operations where remote_id='pay_agreement_writeoff' and state<>'closed') then
    raise exception 'agreement write-off left the Asaas operation open';
  end if;
  perform public.release_sale_payment_creation(v_claim);
end$$;
reset role;
