-- Run after all migrations in the isolated Supabase test database; the runner wraps this file in a transaction.
do $$declare k text; begin
  for k in select unnest(array['store','owner','finance','customer','app','sale','installment']) loop
    perform set_config('qa.contract_payment.' || k, gen_random_uuid()::text, true);
  end loop;
  perform set_config('qa.contract_payment.event_id', 'qa-consent-' || gen_random_uuid()::text, true);
  perform set_config('qa.contract_payment.charge_id', 'asaas:production:pay_' || replace(gen_random_uuid()::text,'-',''), true);
  perform set_config('qa.contract_payment.token', translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);
  perform set_config('qa.contract_payment.portal_token', translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_'), true);
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.contract_payment.owner')::uuid,current_setting('qa.contract_payment.owner')||'@example.invalid'),
  (current_setting('qa.contract_payment.finance')::uuid,current_setting('qa.contract_payment.finance')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.contract_payment.store')::uuid,'Contract Consent Payment QA','contract-consent-'||current_setting('qa.contract_payment.store'));
insert into public.user_memberships(user_id,store_id,role)
values(current_setting('qa.contract_payment.owner')::uuid,current_setting('qa.contract_payment.store')::uuid,'store_admin');
insert into public.user_memberships(user_id,role,operator_role)
values(current_setting('qa.contract_payment.finance')::uuid,'operator','finance');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.contract_payment.customer')::uuid,current_setting('qa.contract_payment.store')::uuid,'Consent Payment QA','19100000146','','',current_setting('qa.contract_payment.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.contract_payment.app')::uuid,gen_random_uuid(),current_setting('qa.contract_payment.store')::uuid,current_setting('qa.contract_payment.customer')::uuid,5000,0,1,5000,current_date+30,current_setting('qa.contract_payment.owner')::uuid,now());
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.contract_payment.sale')::uuid,current_setting('qa.contract_payment.store')::uuid,current_setting('qa.contract_payment.app')::uuid,5000,0,1,5000,5000,current_setting('qa.contract_payment.owner')::uuid);
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents)
values(current_setting('qa.contract_payment.installment')::uuid,current_setting('qa.contract_payment.store')::uuid,current_setting('qa.contract_payment.sale')::uuid,1,current_date+30,5000);
set constraints sales_create_contract, sales_zz_require_contract immediate;
do $$ begin
  if not exists(select 1 from public.sale_contracts where sale_id=current_setting('qa.contract_payment.sale')::uuid and status='pending') then
    raise exception 'new sale must have a pending contract for this test';
  end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.contract_payment.owner'),'role','service_role')::text,true);
set local role service_role;
reset role;
insert into public.bank_charge_history(charge_id,target_kind,target_id,store_id,amount_cents,expires_at)
values(current_setting('qa.contract_payment.charge_id'),'installment',current_setting('qa.contract_payment.installment')::uuid,
  current_setting('qa.contract_payment.store')::uuid,5000,now()+interval '1 day');
set local role service_role;
update public.installments set provider_charge_id=current_setting('qa.contract_payment.charge_id')
where id=current_setting('qa.contract_payment.installment')::uuid;
do $$declare v_outcome text; v_event uuid; begin
  v_outcome:=public.record_provider_payment('asaas',current_setting('qa.contract_payment.event_id'),
    current_setting('qa.contract_payment.charge_id'),5000,now());
  if v_outcome is distinct from 'contract_consent_missing' then raise exception 'unaccepted contract payment settled or was misclassified: %',v_outcome; end if;
  select id into v_event from public.provider_webhook_events where provider='asaas' and event_id=current_setting('qa.contract_payment.event_id');
  if v_event is null then raise exception 'provider payment event was not saved'; end if;
  perform set_config('qa.contract_payment.event',v_event::text,true);
  if exists(select 1 from public.installments where id=current_setting('qa.contract_payment.installment')::uuid and status='paid') then
    raise exception 'installment was marked paid before contract acceptance';
  end if;
end$$;
reset role;

do $$declare v_kind text; v_outcome text; begin
  select kind,outcome into v_kind,v_outcome from private.reconciliation_items()
  where ref=current_setting('qa.contract_payment.event');
  if v_kind is distinct from 'payment_problem' or v_outcome is distinct from 'contract_consent_missing' then
    raise exception 'received money without consent is not visible in reconciliation';
  end if;
end$$;

update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Consent Payment QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.contract_payment.sale')::uuid and status='pending';
set constraints all immediate;

insert into public.customer_sessions(cpf,token_hash)
values ('19100000146',encode(extensions.digest(current_setting('qa.contract_payment.token'),'sha256'),'hex'));
insert into public.customer_portal_links(store_id,sale_id,token_hash,created_by,expires_at)
values(current_setting('qa.contract_payment.store')::uuid,current_setting('qa.contract_payment.sale')::uuid,
  encode(extensions.digest(current_setting('qa.contract_payment.portal_token'),'sha256'),'hex'),
  current_setting('qa.contract_payment.owner')::uuid,now()+interval '30 days');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$ declare denied boolean:=false; begin
  perform public.audit_customer_contract_access(current_setting('qa.contract_payment.token'),current_setting('qa.contract_payment.sale')::uuid,'customer_session');
  perform public.audit_customer_contract_access(current_setting('qa.contract_payment.portal_token'),current_setting('qa.contract_payment.sale')::uuid,'portal_link');
  begin
    perform public.audit_customer_contract_access(current_setting('qa.contract_payment.token'),gen_random_uuid(),'customer_session');
  exception when sqlstate 'P0002' then denied:=true;
  end;
  if not denied then raise exception 'customer token accessed another sale contract'; end if;
  if not exists(select 1 from public.audit_events where event_type='contract.accessed'
    and details->>'sale_id'=current_setting('qa.contract_payment.sale') and details->>'channel'='customer_session' and details->>'audience'='customer') then
    raise exception 'customer contract access was not audited';
  end if;
  if not exists(select 1 from public.audit_events where event_type='contract.accessed'
    and details->>'sale_id'=current_setting('qa.contract_payment.sale') and details->>'channel'='portal_link' and details->>'audience'='customer') then
    raise exception 'portal contract access was not audited';
  end if;
end $$;
reset role;

insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),current_setting('qa.contract_payment.finance')::uuid,'verified','totp',now(),now());
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.contract_payment.finance'),'role','authenticated','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
do $$declare v_outcome text; begin
  v_outcome:=public.reprocess_reconciliation_payment(current_setting('qa.contract_payment.event')::uuid,
    'contract_consent_missing','Contrato aceito após conferência','QA: aceite registrado antes da baixa manual');
  if v_outcome is distinct from 'installment_paid' then raise exception 'payment was not safely reprocessed after acceptance: %',v_outcome; end if;
end$$;
reset role;

do $$ begin
  if not exists(select 1 from public.installments where id=current_setting('qa.contract_payment.installment')::uuid and status='paid') then
    raise exception 'accepted contract payment was not applied after explicit reconciliation';
  end if;
  if not exists(select 1 from public.provider_webhook_events where id=current_setting('qa.contract_payment.event')::uuid and outcome='installment_paid') then
    raise exception 'reconciled provider event was not updated';
  end if;
  if not exists(select 1 from public.reconciliation_reviews where kind='payment' and ref=current_setting('qa.contract_payment.event') and resolution_type='reprocessed') then
    raise exception 'manual reprocessing was not audited';
  end if;
end$$;
select 'QA_CONTRACT_CONSENT_PAYMENT: pending receipt held for review; accepted and audited reprocessing succeeds';
