-- Run after migration 154 in an enclosing transaction; ROLLBACK every fixture. No bank call is made.
do $$declare k text; begin
 for k in select unnest(array['owner','store','customer','foreign_customer','app','foreign_app','sale','foreign_sale','agreement','foreign_agreement','item','foreign_item']) loop
  perform set_config('qa.cp.'||k,gen_random_uuid()::text,true);
 end loop;
 for k in select unnest(array['token','expired','revoked','foreign','session','session_foreign']) loop
  perform set_config('qa.cp.'||k,replace(gen_random_uuid()::text,'-','')||'portalqa001',true);
 end loop;
end$$;
insert into auth.users(id,email) values(current_setting('qa.cp.owner')::uuid,current_setting('qa.cp.owner')||'@example.invalid');
insert into public.stores(id,name,slug,billing_start_on) values(current_setting('qa.cp.store')::uuid,'Portal Payments QA','portal-qa-'||current_setting('qa.cp.store'),current_date+30);
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.cp.owner')::uuid,current_setting('qa.cp.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.cp.customer')::uuid,current_setting('qa.cp.store')::uuid,'Portal QA','19100000146','11900000146','portal-qa@example.invalid',current_setting('qa.cp.owner')::uuid),
 (current_setting('qa.cp.foreign_customer')::uuid,current_setting('qa.cp.store')::uuid,'Foreign Portal QA','19100000147','11900000147','foreign-portal-qa@example.invalid',current_setting('qa.cp.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
select current_setting('qa.cp.'||app)::uuid,gen_random_uuid(),current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||customer)::uuid,30000,3,10000,current_date+30,current_setting('qa.cp.owner')::uuid,now()
from (values('app','customer'),('foreign_app','foreign_customer'))t(app,customer);
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
select current_setting('qa.cp.'||sale)::uuid,current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||app)::uuid,30000,0,3,10000,30000,current_setting('qa.cp.owner')::uuid
from (values('sale','app'),('foreign_sale','foreign_app'))t(sale,app);
insert into public.customer_portal_links(store_id,sale_id,token_hash,expires_at,revoked_at)
select current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||case when k='foreign' then 'foreign_sale' else 'sale' end)::uuid,
 encode(extensions.digest(current_setting('qa.cp.'||k),'sha256'),'hex'),now()+case when k='expired' then interval '-1 day' else interval '1 day' end,
 case when k='revoked' then now() end from unnest(array['token','expired','revoked','foreign'])k;
insert into public.customer_sessions(cpf,token_hash,expires_at,last_seen_at)
values
 ('19100000146',encode(extensions.digest(current_setting('qa.cp.session'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day'),
 ('19100000147',encode(extensions.digest(current_setting('qa.cp.session_foreign'),'sha256'),'hex'),now()+interval '1 day',now()-interval '1 day');
update public.sales set entry_cents=5000,entry_status='pending',entry_charge_method='customer_pix',entry_pix_copy_paste='PIX CUSTOMER QA',entry_charge_expires_at=now()+interval '1 day'
where id=current_setting('qa.cp.sale')::uuid;
update public.sales set entry_cents=5000,entry_status='pending',entry_charge_method='store_pix',entry_pix_copy_paste='PIX STORE QA',entry_charge_expires_at=now()+interval '1 day'
where id=current_setting('qa.cp.foreign_sale')::uuid;
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,provider_charge_id,pix_copy_paste,pix_expires_at)
select current_setting('qa.cp.store')::uuid,current_setting('qa.cp.sale')::uuid,n,current_date+30,10000,'issued',
 case when n<3 then 'qa-'||n||'-'||gen_random_uuid()::text end,case when n=2 then 'TEST PIX' end,case when n=2 then now()+interval '1 day' end
from generate_series(1,3)n;
insert into public.agreements(id,store_id,sale_id,original_cents,late_charges_cents,discount_cents,total_cents,installment_count,store_share_cents,created_by)
select current_setting('qa.cp.'||agreement)::uuid,current_setting('qa.cp.store')::uuid,current_setting('qa.cp.'||sale)::uuid,30000,0,0,30000,3,25000,current_setting('qa.cp.owner')::uuid
from (values('agreement','sale'),('foreign_agreement','foreign_sale'))t(agreement,sale);
insert into public.agreement_installments(id,agreement_id,store_id,number,due_on,amount_cents,status)
values(current_setting('qa.cp.item')::uuid,current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,1,current_date-3,10000,'open'),
 (current_setting('qa.cp.foreign_item')::uuid,current_setting('qa.cp.foreign_agreement')::uuid,current_setting('qa.cp.store')::uuid,1,current_date+30,10000,'open');
insert into public.agreement_installments(agreement_id,store_id,number,due_on,amount_cents,status,paid_at,paid_amount_cents)
values(current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,2,current_date,10000,'paid',now(),10000),
 (current_setting('qa.cp.agreement')::uuid,current_setting('qa.cp.store')::uuid,3,current_date+30,10000,'cancelled',null,null);

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare k text; target record; overview jsonb; foreign_overview jsonb; portal jsonb; foreign_portal jsonb; customer_purchase jsonb; store_purchase jsonb; begin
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
 select * into strict target from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1);
 if target.agreement_installment_id<>current_setting('qa.cp.item')::uuid or target.amount_cents<10000 or target.payer_cpf<>'19100000146' then raise exception 'wrong target or amount'; end if;
 select * into strict target from public.portal_agreement_pix_target(current_setting('qa.cp.foreign'),1);
 if target.agreement_installment_id<>current_setting('qa.cp.foreign_item')::uuid or target.payer_cpf<>'19100000147' then raise exception 'cross-customer portal target'; end if;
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
 if customer_purchase->>'entry_charge_method' is distinct from 'customer_pix' or customer_purchase->>'entry_pix' is distinct from 'PIX CUSTOMER QA'
 or portal->>'entry_charge_method' is distinct from 'customer_pix' or portal->>'entry_pix' is distinct from 'PIX CUSTOMER QA' then raise exception 'pending customer Pix missing from portal payload'; end if;
 if store_purchase->>'entry_charge_method' is distinct from 'store_pix' or store_purchase->'entry_pix' is distinct from 'null'::jsonb
 or foreign_portal->>'entry_charge_method' is distinct from 'store_pix' or foreign_portal->'entry_pix' is distinct from 'null'::jsonb then raise exception 'store Pix exposed as customer payment'; end if;
 if (overview#>>'{purchases,0,installments,0,has_boleto_charge}')::boolean is distinct from true
 or (portal#>>'{installments,0,has_boleto_charge}')::boolean is distinct from true
 or overview#>>'{purchases,0,installments,0,boleto_url}' is not null
 or portal#>>'{installments,0,boleto_url}' is not null then raise exception 'boleto without URL not detected'; end if;
 if (overview#>>'{purchases,0,installments,1,has_boleto_charge}')::boolean is distinct from false
 or (portal#>>'{installments,1,has_boleto_charge}')::boolean is distinct from false
 or (portal#>>'{installments,2,has_boleto_charge}')::boolean is distinct from false then raise exception 'Pix or no charge mistaken for boleto'; end if;
 if jsonb_array_length(overview->'purchases')<>1 or portal->>'customer_first_name'<>'Portal' or portal ? 'payer_cpf' then raise exception 'overview isolation or portal payload changed'; end if;
end$$;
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
update public.sales set status='cancelled' where id=current_setting('qa.cp.sale')::uuid;
-- Even if an inconsistent agreement stays active, the cancelled sale must stop payment.
update public.agreements set status='active' where id=current_setting('qa.cp.agreement')::uuid;
set local role anon;
do $$begin
 if exists(select 1 from public.portal_agreement_pix_target(current_setting('qa.cp.token'),1)) then raise exception 'cancelled sale payable'; end if;
 if has_table_privilege('anon','public.agreement_installments','SELECT') then raise exception 'anonymous direct table access'; end if;
end$$;
reset role;
do $$begin
 if (select last_seen_at from public.customer_sessions where token_hash=encode(extensions.digest(current_setting('qa.cp.session'),'sha256'),'hex'))<now()-interval '1 minute' then raise exception 'overview stopped refreshing session'; end if;
 if (select view_count from public.customer_portal_links where token_hash=encode(extensions.digest(current_setting('qa.cp.token'),'sha256'),'hex'))<>1 then raise exception 'resolver changed portal view count'; end if;
 if (select provolatile from pg_proc where oid='public.portal_agreement_pix_target(text,integer)'::regprocedure)<>'s' then raise exception 'resolver should be read only'; end if;
end$$;
