-- Run after migration 184 inside one transaction; always ROLLBACK (scripts/run-sql-tests.sh does it).
do $$declare k text; begin
  for k in select unnest(array['op','admin','xs','ys','nobody','store','cust','appx','appy','salex','saley','adv1','adv2','adv3','appa1','appa2','appa3','cet','appc','contractless','app_contractless']) loop
    perform set_config('qa.fix.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) select current_setting('qa.fix.'||k)::uuid, current_setting('qa.fix.'||k)||'@example.invalid' from unnest(array['op','admin','xs','ys','nobody']) k;
insert into public.stores(id,name,slug,billing_start_on,staff_sees_own_only)
values(current_setting('qa.fix.store')::uuid,'Audit Fixes QA','audit-fix-'||current_setting('qa.fix.store'),current_date+30,true);
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.fix.op')::uuid,'operator','admin');
insert into public.user_memberships(user_id,store_id,role) values
 (current_setting('qa.fix.admin')::uuid,current_setting('qa.fix.store')::uuid,'store_admin'),
 (current_setting('qa.fix.xs')::uuid,current_setting('qa.fix.store')::uuid,'store_staff'),
 (current_setting('qa.fix.ys')::uuid,current_setting('qa.fix.store')::uuid,'store_staff');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.fix.cust')::uuid,current_setting('qa.fix.store')::uuid,'Cliente Auditoria QA','19100000146','','',current_setting('qa.fix.admin')::uuid);

-- Sale with one installment per call; entry paid manually when p_entry_paid.
create function pg_temp.mk_sale(p_sale uuid, p_app uuid, p_owner uuid, p_entry bigint, p_installment bigint, p_due date) returns void language plpgsql as $$
begin
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(p_app,gen_random_uuid(),current_setting('qa.fix.store')::uuid,current_setting('qa.fix.cust')::uuid,1000+p_entry,p_entry,1,p_installment,p_due,p_owner,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(p_sale,current_setting('qa.fix.store')::uuid,p_app,1000+p_entry,p_entry,1,p_installment,p_installment,p_owner);
  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
  values(current_setting('qa.fix.store')::uuid,p_sale,1,p_due,p_installment);
end $$;
grant execute on function pg_temp.mk_sale(uuid,uuid,uuid,bigint,bigint,date) to service_role;
select pg_temp.mk_sale(current_setting('qa.fix.salex')::uuid,current_setting('qa.fix.appx')::uuid,current_setting('qa.fix.xs')::uuid,500,1000,current_date+30);
select pg_temp.mk_sale(current_setting('qa.fix.saley')::uuid,current_setting('qa.fix.appy')::uuid,current_setting('qa.fix.ys')::uuid,0,1000,current_date+30);
select pg_temp.mk_sale(current_setting('qa.fix.cet')::uuid,current_setting('qa.fix.appc')::uuid,current_setting('qa.fix.admin')::uuid,500,1100,(now() at time zone 'America/Sao_Paulo')::date+365);
set constraints all immediate;

-- 1. Account without a store cannot create/revoke links; own-only staff only for their own sales (6, 7).
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.nobody'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin perform public.create_portal_link(current_setting('qa.fix.salex')::uuid); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'account without store created a link'; end if;
  denied:=false;
  begin perform public.revoke_portal_links(current_setting('qa.fix.salex')::uuid); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'account without store revoked links'; end if;
  if (select count(*) from public.sale_contracts)<>0 then raise exception 'account without store reads contracts'; end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.xs'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; v_token text; begin
  v_token:=public.create_portal_link(current_setting('qa.fix.salex')::uuid);
  if length(v_token)<>43 then raise exception 'own sale link not created'; end if;
  begin perform public.create_portal_link(current_setting('qa.fix.saley')::uuid); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'own-only staff created link for a colleague sale'; end if;
  if (select count(*) from public.sale_contracts)<>1 then raise exception 'own-only staff reads colleague contracts: %',(select count(*) from public.sale_contracts); end if;
  denied:=false;
  begin perform public.cancel_application(current_setting('qa.fix.appy')::uuid,'tentativa indevida'); exception when no_data_found then denied:=true; end;
  if not denied then raise exception 'own-only staff cancelled a colleague proposal'; end if;
  denied:=false;
  begin perform public.complete_sale(current_setting('qa.fix.appy')::uuid,current_date+1); exception when no_data_found then denied:=true; end;
  if not denied then raise exception 'own-only staff completed a colleague proposal'; end if;
  perform public.cancel_application(current_setting('qa.fix.appx')::uuid,'proposta própria');
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.fix.admin'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  if (select count(*) from public.sale_contracts where store_id=current_setting('qa.fix.store')::uuid)<>3 then raise exception 'store admin lost contract visibility'; end if;
end$$;
reset role;

-- A cashier cannot read a colleague's contract or mint its customer portal link,
-- even when the store allows staff to see all sales.
update public.stores set staff_sees_own_only=false where id=current_setting('qa.fix.store')::uuid;
update public.user_memberships set staff_profile='caixa' where user_id=current_setting('qa.fix.ys')::uuid and store_id=current_setting('qa.fix.store')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.ys'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; n integer; begin
  if (select private.store_can('vender')) then raise exception 'cashier has selling permission'; end if;
  select count(*) into n from public.sale_contracts where sale_id=current_setting('qa.fix.salex')::uuid;
  if n<>0 then raise exception 'cashier read a colleague contract without selling permission'; end if;
  begin perform public.audit_sale_contract_access(current_setting('qa.fix.salex')::uuid);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'cashier audited a colleague contract without selling permission'; end if;
  denied:=false;
  begin perform public.create_portal_link(current_setting('qa.fix.salex')::uuid);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'cashier created a colleague portal link without selling permission'; end if;
end$$;
reset role;
update public.stores set staff_sees_own_only=true where id=current_setting('qa.fix.store')::uuid;
update public.user_memberships set staff_profile=null where user_id=current_setting('qa.fix.ys')::uuid and store_id=current_setting('qa.fix.store')::uuid;

-- 12. Product and variants are atomic: a bad variant leaves no product behind.
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.fix.admin'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare r jsonb; failed boolean:=false; v_values jsonb; begin
  v_values:=jsonb_build_object('kind','product','niche',null,'category',null,'name','Produto QA Atomico','brand',null,'sku','QA-ATOMIC','barcode',null,'unit','un','description',null,
    'price_cents',5000,'cost_cents',null,'entry_cents',0,'installment_count',3,'payment_frequency','monthly','attributes','{}'::jsonb,'track_stock',true,'min_stock',0,'photo_paths','[]'::jsonb);
  begin
    perform public.save_store_product(null,v_values,jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'attributes','{}'::jsonb,'sku',null,'price_cents',null)));
  exception when invalid_parameter_value then failed:=true; end;
  if not failed or exists(select 1 from public.store_products where sku='QA-ATOMIC') then raise exception 'partial product save'; end if;
  r:=public.save_store_product(null,v_values,jsonb_build_array(jsonb_build_object('attributes',jsonb_build_object('cor','azul'),'sku','QA-V1','price_cents',null)));
  if jsonb_array_length(r->'created_variants')<>1 or (select count(*) from public.product_variants where product_id=(r->>'id')::uuid and active)<>1 then raise exception 'variant not created'; end if;
  r:=public.save_store_product((r->>'id')::uuid,v_values,'[]'::jsonb);
  if exists(select 1 from public.product_variants where product_id=(r->>'id')::uuid and active) then raise exception 'removed variant stayed active'; end if;
end$$;
reset role;

-- 15. CET on a 365-day basis: financed 1.000, one payment of 1.100 after 365 days = 10% a year.
do $$begin
  if abs(private.cet_annual_rate(current_setting('qa.fix.cet')::uuid)-0.10)>0.0005 then raise exception 'CET not on 365-day basis: %',private.cet_annual_rate(current_setting('qa.fix.cet')::uuid); end if;
  if (select body from public.sale_contracts where sale_id=current_setting('qa.fix.cet')::uuid) not like '%CET): 10,00%% ao ano%365 dias%' then raise exception 'CET text'; end if;
end$$;

-- 2. Reversing a manual entry cancels an unsent advance and refuses one already sent.
select pg_temp.mk_sale(current_setting('qa.fix.adv1')::uuid,current_setting('qa.fix.appa1')::uuid,current_setting('qa.fix.admin')::uuid,500,1000,current_date+30);
select pg_temp.mk_sale(current_setting('qa.fix.adv2')::uuid,current_setting('qa.fix.appa2')::uuid,current_setting('qa.fix.admin')::uuid,500,1000,current_date+30);
set constraints all immediate;
update public.sales set entry_status='paid',entry_paid_at=now(),entry_paid_method='manual' where id in (current_setting('qa.fix.adv1')::uuid,current_setting('qa.fix.adv2')::uuid);
update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='Cliente Auditoria QA',accepted_sha256=body_sha256,
  accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id in (current_setting('qa.fix.adv1')::uuid,current_setting('qa.fix.adv2')::uuid,current_setting('qa.fix.salex')::uuid);
do $$begin
  if (select count(*) from public.store_payouts where source='advance' and status='awaiting_approval' and sale_id in (current_setting('qa.fix.adv1')::uuid,current_setting('qa.fix.adv2')::uuid))<>2 then raise exception 'advances not created'; end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  perform public.reverse_manual_entry_payment(current_setting('qa.fix.adv1')::uuid,'entrada desfeita no teste');
  if exists(select 1 from public.store_payouts where sale_id=current_setting('qa.fix.adv1')::uuid and source='advance' and status<>'cancelled') then raise exception 'advance survived entry reversal'; end if;
  if (select entry_status from public.sales where id=current_setting('qa.fix.adv1')::uuid)<>'pending' then raise exception 'entry not reopened'; end if;
end$$;
reset role;
update public.store_payouts set status='processing',attempts=1,provider_transfer_id='qa-transfer' where sale_id=current_setting('qa.fix.adv2')::uuid and source='advance';
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin perform public.reverse_manual_entry_payment(current_setting('qa.fix.adv2')::uuid,'entrada desfeita no teste'); exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'entry reversed after the advance was sent'; end if;
end$$;
reset role;

-- 10. Cash balance subtracts completed advances in the period.
update public.store_payouts set status='completed',completed_at=now() where sale_id=current_setting('qa.fix.adv2')::uuid and source='advance';
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.fix.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare r record; v_adv bigint; begin
  select amount_cents into v_adv from public.store_payouts where sale_id=current_setting('qa.fix.adv2')::uuid and source='advance';
  select * into r from public.operator_dashboard(current_date-1) where store_id=current_setting('qa.fix.store')::uuid;
  if r.received_cents-r.credmais_share_cents<>v_adv then raise exception 'cash balance ignores advances: received %, balance %, advance %',r.received_cents,r.credmais_share_cents,v_adv; end if;
end$$;
reset role;

-- 3. Remote charges of targets no longer owed are listed for cancellation.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.reserve_sale_cancellation(current_setting('qa.fix.salex')::uuid);
update public.sales set status='cancelled' where id=current_setting('qa.fix.salex')::uuid;
reset role;
update public.installments set status='cancelled' where sale_id=current_setting('qa.fix.salex')::uuid;
-- Legacy open charges can outlive a cancellation; model that historical state without weakening production guards.
alter table public.asaas_operations disable trigger guard_active_sale_asaas_operation;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare a jsonb; id1 uuid; id2 uuid; installment_id uuid; begin
  select id into strict installment_id from public.installments where sale_id=current_setting('qa.fix.salex')::uuid;
  a:=public.claim_asaas_operation(current_setting('qa.fix.store')::uuid,'sandbox','charge','qa-fix-entry','entry:'||current_setting('qa.fix.salex'),repeat('a',64),500,'PIX','qa_fix_entry');
  id1:=(a->>'id')::uuid;
  a:=public.claim_asaas_operation(current_setting('qa.fix.store')::uuid,'sandbox','charge','qa-fix-installment','installment:'||installment_id::text,repeat('b',64),1000,'PIX','qa_fix_installment');
  id2:=(a->>'id')::uuid;
  perform set_config('qa.fix.op1',id1::text,true); perform set_config('qa.fix.op2',id2::text,true);
end$$;
reset role;
update public.asaas_operations set state='created',remote_id=case id when current_setting('qa.fix.op1')::uuid then 'pay_qa_entry' else 'pay_qa_installment' end
where id in (current_setting('qa.fix.op1')::uuid,current_setting('qa.fix.op2')::uuid);
alter table public.asaas_operations enable trigger guard_active_sale_asaas_operation;
set local role service_role;
do $$begin
  if not exists(select 1 from public.stale_installment_boletos('sandbox',100) where operation_id=current_setting('qa.fix.op1')::uuid) then raise exception 'entry charge of a cancelled sale not swept'; end if;
  if not exists(select 1 from public.stale_installment_boletos('sandbox',100) where operation_id=current_setting('qa.fix.op2')::uuid) then raise exception 'charge of a cancelled installment not swept'; end if;
end$$;
reset role;
select set_config('qa.fix.contractless', gen_random_uuid()::text, true);
select set_config('qa.fix.app_contractless', gen_random_uuid()::text, true);
set local role service_role;
do $$declare blocked boolean:=false; begin
  begin
    delete from public.contract_templates;
    perform pg_temp.mk_sale(current_setting('qa.fix.contractless')::uuid,current_setting('qa.fix.app_contractless')::uuid,current_setting('qa.fix.admin')::uuid,0,1000,current_date+30);
    set constraints all immediate;
  exception when sqlstate 'P0001' then blocked:=true;
  end;
  if not blocked then raise exception 'sale committed without a contract template'; end if;
  if exists(select 1 from public.sales where id=current_setting('qa.fix.contractless')::uuid)
    or exists(select 1 from public.applications where id=current_setting('qa.fix.app_contractless')::uuid) then
    raise exception 'contractless sale transaction left partial rows';
  end if;
  if not exists(select 1 from public.contract_templates) then raise exception 'failed contractless attempt removed the template fixture'; end if;
end$$;
reset role;
select 'QA_AUDIT_FIXES_PASS';
