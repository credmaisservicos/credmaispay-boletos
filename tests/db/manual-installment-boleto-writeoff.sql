-- Isolated regression fixture; the SQL test runner wraps this file in a transaction and rolls it back.
do $$declare k text; begin
  for k in select unnest(array['store','owner','operator','customer','app','sale','installment','authorization']) loop
    perform set_config('qa.manual_boleto.'||k,gen_random_uuid()::text,true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.manual_boleto.owner')::uuid,current_setting('qa.manual_boleto.owner')||'@example.invalid'),
  (current_setting('qa.manual_boleto.operator')::uuid,current_setting('qa.manual_boleto.operator')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.manual_boleto.store')::uuid,'Manual Boleto Guard QA','manual-boleto-'||current_setting('qa.manual_boleto.store'));
insert into public.user_memberships(user_id,store_id,role)
values(current_setting('qa.manual_boleto.owner')::uuid,current_setting('qa.manual_boleto.store')::uuid,'store_admin');
insert into public.user_memberships(user_id,role,operator_role)
values(current_setting('qa.manual_boleto.operator')::uuid,'operator','finance');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.manual_boleto.customer')::uuid,current_setting('qa.manual_boleto.store')::uuid,'Manual Boleto Guard QA','19100000146','','',current_setting('qa.manual_boleto.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.manual_boleto.app')::uuid,gen_random_uuid(),current_setting('qa.manual_boleto.store')::uuid,current_setting('qa.manual_boleto.customer')::uuid,10000,0,1,10000,current_date-30,current_setting('qa.manual_boleto.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.manual_boleto.sale')::uuid,current_setting('qa.manual_boleto.store')::uuid,current_setting('qa.manual_boleto.app')::uuid,10000,0,1,10000,10000,current_setting('qa.manual_boleto.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values(current_setting('qa.manual_boleto.installment')::uuid,current_setting('qa.manual_boleto.store')::uuid,current_setting('qa.manual_boleto.sale')::uuid,1,current_date-30,10000);
set constraints all immediate;
do $$declare denied boolean:=false; v_sale uuid:=current_setting('qa.manual_boleto.sale')::uuid; v_item uuid:=current_setting('qa.manual_boleto.installment')::uuid; begin
  if not exists(select 1 from public.sale_contracts where sale_id=v_sale and status='pending') then
    raise exception 'new sale must have a pending contract before this guard check';
  end if;
  begin
    insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,
      external_reference,remote_id,state)
    values(current_setting('qa.manual_boleto.store')::uuid,'production','charge','manual-writeoff-contract-guard-'||v_item::text,
      'installment:'||v_item::text,repeat('c',64),10000,'PIX','manual-writeoff-contract-guard-'||v_item::text,'pay_contract_guard','created');
  exception when sqlstate '22023' then
    if sqlerrm <> 'sale contract acceptance required' then raise; end if;
    denied:=true;
  end;
  if not denied then raise exception 'Asaas charge passed before contract acceptance'; end if;
end$$;

update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Manual Boleto Guard QA',
  accepted_ip='192.0.2.10',accepted_user_agent='Manual Boleto Guard QA fixture',accepted_sha256=body_sha256,accepted_pdf_sha256=repeat('a',64),
  accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.manual_boleto.sale')::uuid and status='pending';
do $$begin
  if not exists(select 1 from public.sale_contracts where sale_id=current_setting('qa.manual_boleto.sale')::uuid
    and status='accepted' and accepted_at is not null and accepted_sha256=body_sha256
    and accepted_pdf_sha256 is not null and accepted_pdf_path is not null and accepted_channel='customer_session') then
    raise exception 'manual write-off fixture failed to prepare canonical accepted contract';
  end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare r jsonb; denied boolean; v_claim uuid; v_item uuid:=current_setting('qa.manual_boleto.installment')::uuid; begin
  update public.installments set status='issued',boleto_url='https://example.invalid/manual-url-only',digitable_line=null,provider_charge_id=null
    where id=v_item;
  denied:=false;
  begin perform public.reserve_manual_writeoff_for_confirmation('installment',v_item,current_date,10000);
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'installment with URL-only manual boleto was written off'; end if;
  if exists(select 1 from public.sale_payment_creations where sale_id=current_setting('qa.manual_boleto.sale')::uuid and kind='manual_writeoff' and expires_at>now()) then
    raise exception 'URL-only manual boleto left a write-off reservation';
  end if;

  update public.installments set status='scheduled',boleto_url=null,digitable_line='00190000000000000000000000000000000000000000',provider_charge_id=null
    where id=v_item;
  denied:=false;
  begin perform public.reserve_manual_writeoff_for_confirmation('installment',v_item,current_date,10000);
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'installment with line-only manual boleto was written off'; end if;

  update public.installments set status='issued',boleto_url='https://asaas.example.invalid/pay_guard',digitable_line='00190000000000000000000000000000000000000000',provider_charge_id='asaas:production:pay_guard'
    where id=v_item;
  r:=public.reserve_manual_writeoff_for_confirmation('installment',v_item,current_date,10000);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null or not coalesce((r->'charge_ids') ? 'asaas:production:pay_guard',false) then
    raise exception 'tracked Asaas boleto was not reserved for cancellation';
  end if;
  perform public.invalidate_manual_payment_pix(v_claim);
  if exists(select 1 from public.installments where id=v_item and (provider_charge_id is not null or boleto_url is not null or digitable_line is not null)) then
    raise exception 'confirmed write-off cancellation left a stale payment instruction on the installment';
  end if;
  perform public.release_sale_payment_creation(v_claim);

  update public.installments set status='scheduled',boleto_url=null,digitable_line=null,provider_charge_id=null
    where id=v_item;
  r:=public.reserve_manual_writeoff_for_confirmation('installment',v_item,current_date,10000);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null then raise exception 'write-off reservation could not be created for race check'; end if;
  perform set_config('qa.manual_boleto.claim',v_claim::text,true);
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.operator'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.manual_boleto.store'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin
    perform public.register_installment_boleto(current_setting('qa.manual_boleto.installment')::uuid,'https://example.invalid/racing-manual-boleto','00190000000000000000000000000000000000000000');
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'manual boleto registration passed an active write-off reservation'; end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.owner'),'role','service_role')::text,true);
set local role service_role;
do $$begin
  perform public.release_sale_payment_creation(current_setting('qa.manual_boleto.claim')::uuid);
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.operator'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select public.register_installment_boleto(current_setting('qa.manual_boleto.installment')::uuid,'https://example.invalid/manual-registered-boleto','00190000000000000000000000000000000000000000');
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare denied boolean:=false; begin
  begin perform public.reserve_manual_writeoff_for_confirmation('installment',current_setting('qa.manual_boleto.installment')::uuid,current_date,10000);
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'write-off passed after external boleto registration'; end if;
  if exists(select 1 from public.sale_payment_creations where sale_id=current_setting('qa.manual_boleto.sale')::uuid and kind='manual_writeoff' and expires_at>now()) then
    raise exception 'failed write-off left a reservation';
  end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.manual_boleto.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare r jsonb; v_claim uuid; v_item uuid:=current_setting('qa.manual_boleto.installment')::uuid; v_sale uuid:=current_setting('qa.manual_boleto.sale')::uuid; begin
  update public.installments set status='issued',boleto_url=null,digitable_line=null,provider_charge_id='asaas:production:pay_confirmed',pix_copy_paste='confirmed-code'
    where id=v_item;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,
    external_reference,remote_id,state)
  values
    (current_setting('qa.manual_boleto.store')::uuid,'production','charge','manual-writeoff-confirmed-'||v_item::text,
      'installment:'||v_item::text,repeat('a',64),10000,'PIX','manual-confirmed-'||v_item::text,'pay_confirmed','created'),
    (current_setting('qa.manual_boleto.store')::uuid,'production','charge','manual-writeoff-unresolved-'||v_sale::text,
      'payoff:'||v_sale::text,repeat('b',64),10000,'PIX','manual-unresolved-'||v_sale::text,'pay_unresolved','created');
  r:=public.reserve_manual_writeoff_for_confirmation('installment',v_item,current_date,10000);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null or not coalesce((r->'charge_ids') ? 'asaas:production:pay_confirmed',false)
    or not coalesce((r->'charge_ids') ? 'asaas:production:pay_unresolved',false) then
    raise exception 'write-off reservation did not include both tracked Asaas charges';
  end if;
  perform public.reconcile_manual_payment_writeoff_cancellations(v_claim,array['asaas:production:pay_confirmed'],array[]::uuid[]);
  if exists(select 1 from public.installments where id=v_item and (provider_charge_id is not null or pix_copy_paste is not null)) then
    raise exception 'selective reconciliation did not clear the confirmed charge';
  end if;
  if not exists(select 1 from public.asaas_operations where remote_id='pay_confirmed' and state='closed')
    or not exists(select 1 from public.asaas_operations where remote_id='pay_unresolved' and state='created') then
    raise exception 'selective reconciliation changed an unconfirmed Asaas charge';
  end if;
  if not exists(select 1 from public.sale_payment_creations where reservation_id=v_claim and expires_at>now()) then
    raise exception 'selective reconciliation released the write-off claim';
  end if;
  perform public.release_sale_payment_creation(v_claim);
  update public.asaas_operations set state='closed',updated_at=now() where remote_id='pay_unresolved';

  update public.sales set entry_cents=1000,entry_status='pending',entry_charge_id=null where id=v_sale;
  insert into public.pix_automatic_authorizations(id,sale_id,store_id,environment,remote_id,status,frequency,value_cents,customer_id)
  values(current_setting('qa.manual_boleto.authorization')::uuid,v_sale,current_setting('qa.manual_boleto.store')::uuid,
    'production','aut_manual_environment','active','MONTHLY',1000,'qa-manual-boleto');
  r:=public.reserve_manual_writeoff_for_confirmation('entry',v_sale,current_date,null);
  v_claim:=(r->>'reservation_id')::uuid;
  if v_claim is null or jsonb_array_length(coalesce(r->'authorizations','[]'::jsonb))<>1
    or r->'authorizations'->0->>'environment'<>'production' then
    raise exception 'write-off reservation omitted the Pix authorization environment: %',r->'authorizations';
  end if;
  perform public.release_sale_payment_creation(v_claim);
end$$;
reset role;
