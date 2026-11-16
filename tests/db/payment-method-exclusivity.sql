-- Run after all migrations in the isolated Supabase test database; the runner wraps this file in a transaction.
do $$declare k text; begin
  for k in select unnest(array['store','owner','customer','app','sale','installment','installment2']) loop
    perform set_config('qa.payments.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.payments.owner')::uuid,current_setting('qa.payments.owner')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.payments.store')::uuid,'Payment Guard QA','payment-guard-'||current_setting('qa.payments.store'));
insert into public.user_memberships(user_id,store_id,role)
values(current_setting('qa.payments.owner')::uuid,current_setting('qa.payments.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.payments.customer')::uuid,current_setting('qa.payments.store')::uuid,'Payment Guard QA','19100000146','','',current_setting('qa.payments.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.payments.app')::uuid,gen_random_uuid(),current_setting('qa.payments.store')::uuid,current_setting('qa.payments.customer')::uuid,10000,0,2,5000,current_date-30,current_setting('qa.payments.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.payments.sale')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.app')::uuid,10000,0,2,5000,10000,current_setting('qa.payments.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values
  (current_setting('qa.payments.installment')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,1,current_date-30,5000),
  (current_setting('qa.payments.installment2')::uuid,current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,2,current_date-1,5000);
set constraints all immediate;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.payments.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare r jsonb; denied boolean; v_claim uuid; v_proof uuid; v_payoff_amount bigint; v_bundle_amount bigint; begin
  select sum(p.amount_cents+p.late_charges_cents-p.discount_cents) into v_payoff_amount
    from private.sale_payoff_items(current_setting('qa.payments.sale')::uuid,current_date) p;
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
  denied:=false;
  begin
    insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
    values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste');
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'proof request was accepted during payment creation'; end if;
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
  denied:=false;
  begin
    insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
    values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste');
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'proof request was accepted during bundle creation'; end if;
  perform public.attach_reserved_installment_bundle_charge(current_setting('qa.payments.sale')::uuid,v_claim,array[1,2],
    'bundle-test-charge','bundle-test-pix',now()+interval '1 day',v_bundle_amount);
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block payoff'; end if;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block individual Pix'; end if;
  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment2')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'active bundle did not block selected boleto'; end if;
  denied:=false;
  begin
    insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
    values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste');
  exception when invalid_parameter_value then denied:=true;
  end;
  if not denied then raise exception 'proof request was accepted while bundle Pix was active'; end if;
  update public.installment_bundles set status='replaced' where sale_id=current_setting('qa.payments.sale')::uuid and charge_id='bundle-test-charge';

  insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
  values('19100000146','Payment Guard QA',current_setting('qa.payments.store')::uuid,current_setting('qa.payments.sale')::uuid,'comprovante','Comprovante de teste')
  returning id into v_proof;
  r:=public.reserve_installment_pix(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'individual Pix was offered during proof review'; end if;
  r:=public.reserve_sale_payoff(current_setting('qa.payments.sale')::uuid,v_payoff_amount);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'payoff was offered during proof review'; end if;
  r:=public.reserve_installment_boleto(current_setting('qa.payments.installment')::uuid);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'boleto was offered during proof review'; end if;
  r:=public.reserve_installment_bundle(current_setting('qa.payments.sale')::uuid,array[1,2]);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'bundle Pix was offered during proof review'; end if;
  update public.customer_requests set status='closed' where id=v_proof;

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
  r:=public.reserve_installment_bundle(current_setting('qa.payments.sale')::uuid,array[1,2]);
  if not coalesce((r->>'unavailable')::boolean,false) then raise exception 'bundle Pix was offered while payoff Pix is active'; end if;
end$$;
reset role;
