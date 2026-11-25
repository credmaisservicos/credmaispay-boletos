-- Run after migration 154 in an enclosing transaction; ROLLBACK every fixture. No bank call is made.
do $$declare k text; begin
 for k in select unnest(array['owner','store','customer','foreign_customer','legacy_customer','app','foreign_app','legacy_app','sale','foreign_sale','legacy_sale','agreement','foreign_agreement','item','foreign_item','legacy_item']) loop
  perform set_config('qa.cp.'||k,gen_random_uuid()::text,true);
 end loop;
 for k in select unnest(array['token','expired','revoked','foreign','legacy_token','session','session_foreign','legacy_session']) loop
  perform set_config('qa.cp.'||k,replace(gen_random_uuid()::text,'-','')||'portalqa001',true);
 end loop;
end$$;
insert into auth.users(id,email) values(current_setting('qa.cp.owner')::uuid,current_setting('qa.cp.owner')||'@example.invalid');
insert into public.stores(id,name,slug,billing_start_on) values(current_setting('qa.cp.store')::uuid,'Portal Payments QA','portal-qa-'||current_setting('qa.cp.store'),current_date+30);
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.cp.owner')::uuid,current_setting('qa.cp.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.cp.customer')::uuid,current_setting('qa.cp.store')::uuid,'Portal QA','19100000146','11900000146','portal-qa@example.invalid',current_setting('qa.cp.owner')::uuid),
 (current_setting('qa.cp.foreign_customer')::uuid,current_setting('qa.cp.store')::uuid,'Foreign Portal QA','19100000147','11900000147','foreign-portal-qa@example.invalid',current_setting('qa.cp.owner')::uuid),
 (current_setting('qa.cp.legacy_customer')::uuid,current_setting('qa.cp.store')::uuid,'Legacy Portal QA','19100000148','11900000148','legacy-portal-qa@example.invalid',current_setting('qa.cp.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
select current_setting('qa.cp.'||app)::uuid,gen_random_uuid(),current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||customer)::uuid,30000,3,10000,current_date+30,current_setting('qa.cp.owner')::uuid,now()
from (values('app','customer'),('foreign_app','foreign_customer'),('legacy_app','legacy_customer'))t(app,customer);
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
select current_setting('qa.cp.'||sale)::uuid,current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||app)::uuid,30000,0,3,10000,30000,current_setting('qa.cp.owner')::uuid
from (values('sale','app'),('foreign_sale','foreign_app'))t(sale,app);
set constraints sales_create_contract, sales_zz_require_contract immediate;
-- Model a pre-contract legacy sale that predates these deferred contract triggers.
alter table public.sales disable trigger sales_create_contract;
alter table public.sales disable trigger sales_zz_require_contract;
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,created_at)
values(current_setting('qa.cp.legacy_sale')::uuid,current_setting('qa.cp.store')::uuid,current_setting('qa.cp.legacy_app')::uuid,30000,0,3,10000,30000,current_setting('qa.cp.owner')::uuid,timestamptz '2026-10-31 23:59:59.999999+00');
alter table public.sales enable trigger sales_create_contract;
alter table public.sales enable trigger sales_zz_require_contract;
insert into public.customer_portal_links(store_id,sale_id,token_hash,expires_at,revoked_at)
select current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||case when k='foreign' then 'foreign_sale' else 'sale' end)::uuid,
 encode(extensions.digest(current_setting('qa.cp.'||k),'sha256'),'hex'),now()+case when k='expired' then interval '-1 day' else interval '1 day' end,
 case when k='revoked' then now() end from unnest(array['token','expired','revoked','foreign'])k;
insert into public.customer_portal_links(store_id,sale_id,token_hash,expires_at)
values(current_setting('qa.cp.store')::uuid,current_setting('qa.cp.legacy_sale')::uuid,
 encode(extensions.digest(current_setting('qa.cp.legacy_token'),'sha256'),'hex'),now()+interval '1 day');
insert into public.customer_sessions(cpf,token_hash,expires_at,last_seen_at)
values
 ('19100000146',encode(extensions.digest(current_setting('qa.cp.session'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day'),
 ('19100000147',encode(extensions.digest(current_setting('qa.cp.session_foreign'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day'),
 ('19100000148',encode(extensions.digest(current_setting('qa.cp.legacy_session'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day');
update public.sales set entry_cents=5000,entry_status='pending',entry_charge_method='customer_pix',entry_pix_copy_paste='PIX CUSTOMER QA',entry_charge_id='asaas:production:pay_contract_boundary_qa',entry_charge_expires_at=now()+interval '1 day',
 created_at=timestamptz '2026-11-01 00:00:00+00'
where id=current_setting('qa.cp.sale')::uuid;
update public.sales set entry_cents=5000,entry_status='pending',entry_charge_method='store_pix',entry_pix_copy_paste='PIX STORE QA',entry_charge_expires_at=now()+interval '1 day'
where id=current_setting('qa.cp.foreign_sale')::uuid;
update public.sales set entry_cents=5000,entry_status='pending',entry_charge_method='customer_pix',entry_pix_copy_paste='PIX LEGACY QA',entry_charge_id='asaas:production:pay_legacy_qa',entry_charge_expires_at=now()+interval '1 day'
where id=current_setting('qa.cp.legacy_sale')::uuid;
update public.sales set entry_charge_expires_at=null where id=current_setting('qa.cp.legacy_sale')::uuid;
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,provider_charge_id,pix_copy_paste,pix_expires_at)
select current_setting('qa.cp.store')::uuid,current_setting('qa.cp.sale')::uuid,n,current_date+30,10000,'issued',
 case when n<3 then 'qa-'||n||'-'||gen_random_uuid()::text end,case when n=2 then 'TEST PIX' end,case when n=2 then now()+interval '1 day' end
from generate_series(1,3)n;
do $$declare v_item uuid; begin
 insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,provider_charge_id,boleto_url,digitable_line)
 values(current_setting('qa.cp.store')::uuid,current_setting('qa.cp.legacy_sale')::uuid,1,current_date+30,10000,'issued',
  'qa-legacy-'||current_setting('qa.cp.legacy_sale'),'https://example.invalid/legacy-boleto','12345678901234567890') returning id into v_item;
 perform set_config('qa.cp.legacy_item',v_item::text,true);
end$$;
insert into public.agreements(id,store_id,sale_id,original_cents,late_charges_cents,discount_cents,total_cents,installment_count,store_share_cents,created_by)
select current_setting('qa.cp.'||agreement)::uuid,current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||sale)::uuid,30000,0,0,30000,3,25000,current_setting('qa.cp.owner')::uuid
from (values('agreement','sale'),('foreign_agreement','foreign_sale'))t(agreement,sale);
insert into public.agreement_installments(id,agreement_id,store_id,number,due_on,amount_cents,status)
values(current_setting('qa.cp.item')::uuid,current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,1,current_date-3,10000,'open'),
 (current_setting('qa.cp.foreign_item')::uuid,current_setting('qa.cp.foreign_agreement')::uuid,current_setting('qa.cp.store')::uuid,1,current_date+30,10000,'open');
insert into public.agreement_installments(agreement_id,store_id,number,due_on,amount_cents,status,paid_at,paid_amount_cents)
values(current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,2,current_date,10000,'paid',now(),10000),
 (current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,3,current_date+30,10000,'cancelled',null,null);
update public.installments set boleto_url='https://example.invalid/pending-contract',digitable_line='12345678901234567890'
where sale_id=current_setting('qa.cp.sale')::uuid and installment_number=1;
update public.agreement_installments set boleto_url='https://example.invalid/pending-contract-agreement',digitable_line='12345678901234567890'
where id=current_setting('qa.cp.item')::uuid;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare k text; target record; overview jsonb; foreign_overview jsonb; legacy_overview jsonb; portal jsonb; foreign_portal jsonb; legacy_portal jsonb; customer_purchase jsonb; store_purchase jsonb; legacy_purchase jsonb; begin
 for k in select unnest(array['expired','revoked']) loop
  begin
   perform public.portal_agreement_pix_target(current_setting('qa.cp.'||k),1);
   raise exception 'expired/revoked portal token accepted: %',k;
  exception when insufficient_privilege then null; end;
 end loop;
 begin
  perform public.portal_agreement_pix_target(repeat('z',43),1);
  raise exception 'unknown portal token accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.portal_agreement_pix_target(null,1);
  raise exception 'null portal token accepted';
 exception when insufficient_privilege then null; end;
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1))
   or exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.foreign'),1)) then
   raise exception 'Pix target was exposed before contract acceptance';
 end if;
 if public.customer_sale_payoff(current_setting('qa.cp.session'),current_setting('qa.cp.sale')::uuid) is not null
   or public.customer_installment_bundle(current_setting('qa.cp.session'),current_setting('qa.cp.sale')::uuid,array[1,2]) is not null then
   raise exception 'payoff or bundle quote was exposed before contract acceptance';
 end if;
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),2))
 or exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),3))
 or exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),0))
 or exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),361)) then raise exception 'nonpayable agreement target returned'; end if;
 overview:=public.customer_overview(current_setting('qa.cp.session'));
 foreign_overview:=public.customer_overview(current_setting('qa.cp.session_foreign'));
 portal:=public.portal_view(current_setting('qa.cp.token'));
 foreign_portal:=public.portal_view(current_setting('qa.cp.foreign'));
 select value into strict customer_purchase from jsonb_array_elements(overview->'purchases') as purchases(value) where value->>'sale_id'=current_setting('qa.cp.sale');
 select value into strict store_purchase from jsonb_array_elements(foreign_overview->'purchases') as purchases(value) where value->>'sale_id'=current_setting('qa.cp.foreign_sale');
 if customer_purchase->>'contract_payment_allowed' is distinct from 'false'
 or customer_purchase->>'entry_charge_method' is distinct from 'customer_pix' or customer_purchase->'entry_pix' is distinct from 'null'::jsonb
 or portal->>'entry_charge_method' is distinct from 'customer_pix' or portal->'entry_pix' is distinct from 'null'::jsonb then raise exception 'pending-contract entry Pix exposed to a customer surface'; end if;
 if customer_purchase->>'contract_payment_allowed' is distinct from 'false' or portal->>'contract_payment_allowed' is distinct from 'false'
   or customer_purchase#>>'{installments,0,boleto_url}' is not null or portal#>>'{installments,0,boleto_url}' is not null
   or customer_purchase#>>'{agreement,installments,0,boleto_url}' is not null or portal#>>'{agreement,installments,0,boleto_url}' is not null then
   raise exception 'pending-contract boleto data remained visible';
 end if;
 if store_purchase->>'entry_charge_method' is distinct from 'store_pix' or store_purchase->'entry_pix' is distinct from 'null'::jsonb
 or foreign_portal->>'entry_charge_method' is distinct from 'store_pix' or foreign_portal->'entry_pix' is distinct from 'null'::jsonb
 or portal->>'payment_review_pending' is distinct from 'false' or foreign_portal->>'payment_review_pending' is distinct from 'false' then raise exception 'store Pix exposed or proof state missing'; end if;
 if (overview#>>'{purchases,0,installments,0,has_boleto_charge}')::boolean is distinct from true
 or (portal#>>'{installments,0,has_boleto_charge}')::boolean is distinct from true
 or overview#>>'{purchases,0,installments,0,boleto_url}' is not null
 or portal#>>'{installments,0,boleto_url}' is not null then raise exception 'boleto without URL not detected'; end if;
 if (overview#>>'{purchases,0,installments,1,has_boleto_charge}')::boolean is distinct from false
 or (portal#>>'{installments,1,has_boleto_charge}')::boolean is distinct from false
 or (portal#>>'{installments,2,has_boleto_charge}')::boolean is distinct from false then raise exception 'Pix or no charge mistaken for boleto'; end if;
 if jsonb_array_length(overview->'purchases')<>1 or portal->>'customer_first_name'<>'Portal' or portal ? 'payer_cpf' then raise exception 'overview isolation or portal payload changed'; end if;
  if has_table_privilege('anon','public.sale_contracts','SELECT') then raise exception 'anonymous direct contract access was granted'; end if;
 legacy_overview:=public.customer_overview(current_setting('qa.cp.legacy_session'));
 legacy_portal:=public.portal_view(current_setting('qa.cp.legacy_token'));
 select value into strict legacy_purchase from jsonb_array_elements(legacy_overview->'purchases') as purchases(value)
   where value->>'sale_id'=current_setting('qa.cp.legacy_sale');
 if legacy_purchase->>'contract_payment_allowed' is distinct from 'true'
   or legacy_portal->>'contract_payment_allowed' is distinct from 'true'
   or legacy_purchase->'entry_pix' is distinct from 'null'::jsonb
   or legacy_portal->'entry_pix' is distinct from 'null'::jsonb
   or legacy_purchase#>>'{installments,0,boleto_url}' is distinct from 'https://example.invalid/legacy-boleto'
   or legacy_portal#>>'{installments,0,boleto_url}' is distinct from 'https://example.invalid/legacy-boleto' then
   raise exception 'pre-cutoff sale without a contract lost its existing payment path';
 end if;
end$$;
reset role;
do $$begin
  if exists(select 1 from public.sale_contracts where sale_id=current_setting('qa.cp.legacy_sale')::uuid) then
    raise exception 'legacy sale fixture unexpectedly has a contract';
  end if;
end$$;
update public.installments set boleto_url=null,digitable_line=null
where sale_id=current_setting('qa.cp.sale')::uuid and installment_number=1;
update public.agreement_installments set boleto_url=null,digitable_line=null where id=current_setting('qa.cp.item')::uuid;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare result jsonb; reservation uuid; legacy_result jsonb; legacy_reservation uuid; begin
  legacy_result:=public.reserve_entry_payment(current_setting('qa.cp.legacy_sale')::uuid,'customer_pix');
  legacy_reservation:=(legacy_result->>'reservation_id')::uuid;
  if legacy_reservation is null or legacy_result->>'active' is not distinct from 'true' then
    raise exception 'legacy entry charge without a validity period was reused';
  end if;
  perform public.release_sale_payment_creation(legacy_reservation);
  update public.sales set entry_charge_expires_at=now()+interval '1 day' where id=current_setting('qa.cp.legacy_sale')::uuid;
  legacy_result:=public.reserve_entry_payment(current_setting('qa.cp.legacy_sale')::uuid,'customer_pix');
  if legacy_result->>'active' is distinct from 'true' then raise exception 'valid legacy entry payment was blocked without a contract'; end if;
  insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
    values(current_setting('qa.cp.legacy_sale')::uuid,'installment',current_setting('qa.cp.legacy_item')::uuid,now()+interval '10 minutes')
    returning reservation_id into legacy_reservation;
  if legacy_reservation is null then raise exception 'legacy installment reservation was blocked without a contract'; end if;
  perform public.release_sale_payment_creation(legacy_reservation);
  result:=public.reserve_entry_payment(current_setting('qa.cp.sale')::uuid,'customer_pix');
  if result->>'unavailable' is distinct from 'true' or exists(select 1 from public.sale_payment_creations where sale_id=current_setting('qa.cp.sale')::uuid and kind='entry') then
    raise exception 'entry charge was reserved before contract acceptance';
  end if;
  begin
    insert into public.sale_payment_creations(sale_id,kind,installment_id,expires_at)
    values(current_setting('qa.cp.sale')::uuid,'installment',
      (select id from public.installments where sale_id=current_setting('qa.cp.sale')::uuid and installment_number=1),now()+interval '10 minutes');
    raise exception 'installment reservation was allowed before contract acceptance';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.reserve_installment_boleto((select id from public.installments
      where sale_id=current_setting('qa.cp.sale')::uuid and installment_number=3));
    raise exception 'boleto reservation was allowed before contract acceptance';
  exception when sqlstate '22023' then null; end;
  begin
    insert into public.pix_automatic_authorizations(store_id,sale_id,environment,remote_id,frequency,value_cents,customer_id,status)
    values(current_setting('qa.cp.store')::uuid,current_setting('qa.cp.sale')::uuid,'production',
      'qa-before-consent-'||current_setting('qa.cp.sale'),'MONTHLY',10000,'qa-customer','created');
    raise exception 'Pix Automatic authorization was allowed before contract acceptance';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.claim_asaas_operation(current_setting('qa.cp.store')::uuid,'production','charge','qa-before-contract',
      'agreement_installment:'||current_setting('qa.cp.item'),'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',10000,'PIX','qa-before-contract');
    raise exception 'provider charge was claimed before contract acceptance';
  exception when sqlstate '22023' then null; end;
  update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Portal QA',accepted_sha256=body_sha256,
    accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
  where sale_id in (current_setting('qa.cp.sale')::uuid,current_setting('qa.cp.foreign_sale')::uuid) and status='pending';
  if not found then raise exception 'pending contract fixture not found'; end if;
  result:=public.reserve_entry_payment(current_setting('qa.cp.sale')::uuid,'customer_pix');
  if result->>'active' is distinct from 'true' then raise exception 'existing entry charge not available after contract acceptance: %',result; end if;
end$$;
update public.sales set entry_charge_method='customer_pix',entry_charge_id='asaas:production:pay_expired_qa',
 entry_pix_copy_paste='PIX FOREIGN CUSTOMER QA',entry_charge_expires_at=now()-interval '1 day'
where id=current_setting('qa.cp.foreign_sale')::uuid;
do $$declare operation jsonb; operation_id uuid; begin
  operation:=public.claim_asaas_operation(current_setting('qa.cp.store')::uuid,'production','charge','qa-foreign-manual-boleto',
    'agreement_installment:'||current_setting('qa.cp.foreign_item'),repeat('c',64),10000,'BOLETO','qa_foreign_manual_boleto');
  operation_id:=(operation->>'id')::uuid;
  update public.asaas_operations set state='created',remote_id='pay_foreign_manual' where id=operation_id;
  update public.agreement_installments set pix_charge_id='asaas:production:pay_foreign_manual',
    boleto_url='https://example.invalid/foreign-manual',digitable_line='987654321'
  where id=current_setting('qa.cp.foreign_item')::uuid;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare overview jsonb; purchase jsonb; portal jsonb; legacy_overview jsonb; legacy_purchase jsonb; legacy_portal jsonb; target record; begin
  overview:=public.customer_overview(current_setting('qa.cp.session'));
  select value into strict purchase from jsonb_array_elements(overview->'purchases') as purchases(value)
    where value->>'sale_id'=current_setting('qa.cp.sale');
  portal:=public.portal_view(current_setting('qa.cp.token'));
  if purchase#>>'{contract,status}' is distinct from 'accepted'
    or purchase->>'entry_pix' is distinct from 'PIX CUSTOMER QA'
    or portal->>'entry_pix' is distinct from 'PIX CUSTOMER QA' then
    raise exception 'accepted contract did not unlock entry payment in both customer targets';
  end if;
  if purchase->>'contract_payment_allowed' is distinct from 'true' or portal->>'contract_payment_allowed' is distinct from 'true' then
    raise exception 'accepted contract did not unlock customer payment views';
  end if;
  legacy_overview:=public.customer_overview(current_setting('qa.cp.legacy_session'));
  select value into strict legacy_purchase from jsonb_array_elements(legacy_overview->'purchases') as purchases(value)
    where value->>'sale_id'=current_setting('qa.cp.legacy_sale');
  legacy_portal:=public.portal_view(current_setting('qa.cp.legacy_token'));
  if legacy_purchase->>'contract_payment_allowed' is distinct from 'true'
    or legacy_purchase->>'entry_pix' is distinct from 'PIX LEGACY QA'
    or legacy_portal->>'entry_pix' is distinct from 'PIX LEGACY QA' then
    raise exception 'valid legacy entry payment was not preserved';
  end if;
  select * into strict target from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1);
  if target.agreement_installment_id<>current_setting('qa.cp.item')::uuid or target.amount_cents<10000 or target.payer_cpf<>'19100000146' then
    raise exception 'accepted contract did not unlock the correct agreement Pix target';
  end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare result jsonb; reservation uuid; begin
  result:=public.reserve_customer_payment_proof(current_setting('qa.cp.session_foreign'),current_setting('qa.cp.foreign_sale')::uuid);
  reservation:=(result->>'reservation_id')::uuid;
  if reservation is null then
    raise exception 'expired entry charge was not captured for proof cancellation: %',result;
  end if;
  perform set_config('qa.cp.proof_reservation',reservation::text,true);
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$begin
  if not exists(select 1 from public.sale_payment_creations where reservation_id=current_setting('qa.cp.proof_reservation')::uuid
    and proof_charge_ids @> '["asaas:production:pay_expired_qa","asaas:production:pay_foreign_manual"]'::jsonb) then
    raise exception 'expired entry charge was not captured for proof cancellation';
  end if;
  begin
    perform public.claim_asaas_operation(current_setting('qa.cp.store')::uuid,'production','charge','qa-proof',
      'agreement_installment:'||current_setting('qa.cp.foreign_item'),'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',10000,'PIX','qa-proof');
    raise exception 'agreement charge started during payment proof';
  exception when lock_not_available then null; end;
end$$;
insert into public.customer_requests(cpf,customer_name,store_id,sale_id,kind,message)
values('19100000147','Foreign Portal QA',current_setting('qa.cp.store')::uuid,current_setting('qa.cp.foreign_sale')::uuid,'comprovante','Comprovante de teste');
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$ declare portal jsonb; begin
  portal := public.portal_view(current_setting('qa.cp.foreign'));
  if portal->>'payment_review_pending' is distinct from 'true' then raise exception 'open proof state missing from public portal'; end if;
  if portal->'entry_pix' is distinct from 'null'::jsonb or portal#>>'{agreement,installments,0,boleto_url}' is not null
    or portal#>>'{agreement,installments,0,digitable_line}' is not null then raise exception 'existing payment details remained visible during proof review'; end if;
  if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.foreign'),1)) then raise exception 'agreement payment remained available during proof review'; end if;
end $$;
reset role;
update public.agreement_installments set boleto_url='https://example.invalid/qa-boleto' where id=current_setting('qa.cp.item')::uuid;
set local role anon;
do $$begin
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1)) then raise exception 'agreement boleto also offered for Pix'; end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare result jsonb; begin
 result:=public.complete_installment_pix('agreement_installment',current_setting('qa.cp.item')::uuid);
 if result->>'unavailable' is distinct from 'true' then raise exception 'Pix completion ignored agreement boleto'; end if;
end$$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
update public.agreement_installments set boleto_url=null,digitable_line='1' where id=current_setting('qa.cp.item')::uuid;
set local role anon;
do $$begin
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1)) then raise exception 'agreement digitable line also offered for Pix'; end if;
end$$;
reset role;
update public.agreement_installments set digitable_line=null where id=current_setting('qa.cp.item')::uuid;
update public.agreements set status='completed' where id=current_setting('qa.cp.agreement')::uuid;
set local role anon;
do $$begin
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1)) then raise exception 'completed agreement payable'; end if;
end$$;
reset role;
update public.agreements set status='active' where id=current_setting('qa.cp.agreement')::uuid;
update public.sales set entry_charge_expires_at=now()-interval '1 day' where id=current_setting('qa.cp.sale')::uuid;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.reserve_sale_cancellation(current_setting('qa.cp.sale')::uuid);
update public.sales set status='cancelled' where id=current_setting('qa.cp.sale')::uuid;
reset role;
-- Even if an inconsistent agreement stays active, the cancelled sale must stop payment.
update public.agreements set status='active' where id=current_setting('qa.cp.agreement')::uuid;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$begin
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1)) then raise exception 'cancelled sale payable'; end if;
 if has_table_privilege('anon','public.agreement_installments','SELECT') then raise exception 'anonymous direct table access'; end if;
 if has_table_privilege('anon','public.sale_contracts','SELECT') then raise exception 'anonymous direct contract access'; end if;
end$$;
reset role;
do $$begin
 if (select last_seen_at from public.customer_sessions where token_hash=encode(extensions.digest(current_setting('qa.cp.session'),'sha256'),'hex'))<now()-interval '1 minute' then raise exception 'overview stopped refreshing session'; end if;
 if (select view_count from public.customer_portal_links where token_hash=encode(extensions.digest(current_setting('qa.cp.token'),'sha256'),'hex'))<>2 then raise exception 'resolver changed portal view count'; end if;
 if (select provolatile from pg_proc where oid='public.portal_agreement_pix_target(text,integer)'::regprocedure)<>'s' then raise exception 'resolver should be read only'; end if;
end$$;
