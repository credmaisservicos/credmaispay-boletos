-- Run after migrations in the isolated SQL test database; synthetic records are rolled back by the harness.
select set_config('qa.retail.store_a',gen_random_uuid()::text,true);
select set_config('qa.retail.store_b',gen_random_uuid()::text,true);
select set_config('qa.retail.user_a',gen_random_uuid()::text,true);
select set_config('qa.retail.user_b',gen_random_uuid()::text,true);
select set_config('qa.retail.product',gen_random_uuid()::text,true);
select set_config('qa.retail.variant_product',gen_random_uuid()::text,true);
select set_config('qa.retail.variant',gen_random_uuid()::text,true);
select set_config('qa.retail.foreign_product',gen_random_uuid()::text,true);
select set_config('qa.retail.sale_key',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.retail.user_a')::uuid,'qa-retail-a-'||current_setting('qa.retail.user_a')||'@example.invalid'),
  (current_setting('qa.retail.user_b')::uuid,'qa-retail-b-'||current_setting('qa.retail.user_b')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.retail.store_a')::uuid,'Retail QA A','qa-retail-a-'||current_setting('qa.retail.store_a')),
  (current_setting('qa.retail.store_b')::uuid,'Retail QA B','qa-retail-b-'||current_setting('qa.retail.store_b'));
insert into public.user_memberships(user_id,store_id,role) values
  (current_setting('qa.retail.user_a')::uuid,current_setting('qa.retail.store_a')::uuid,'store_admin'),
  (current_setting('qa.retail.user_b')::uuid,current_setting('qa.retail.store_b')::uuid,'store_admin');
insert into public.store_products(id,store_id,name,price_cents,entry_cents,created_by,track_stock,stock_qty)
values
  (current_setting('qa.retail.product')::uuid,current_setting('qa.retail.store_a')::uuid,'Synthetic phone',10000,0,current_setting('qa.retail.user_a')::uuid,true,8),
  (current_setting('qa.retail.variant_product')::uuid,current_setting('qa.retail.store_a')::uuid,'Synthetic phone with variants',10000,0,current_setting('qa.retail.user_a')::uuid,true,0),
  (current_setting('qa.retail.foreign_product')::uuid,current_setting('qa.retail.store_b')::uuid,'Foreign synthetic item',5000,0,current_setting('qa.retail.user_b')::uuid,true,5);
insert into public.product_variants(id,store_id,product_id,attributes,price_cents,stock_qty)
values(current_setting('qa.retail.variant')::uuid,current_setting('qa.retail.store_a')::uuid,current_setting('qa.retail.variant_product')::uuid,'{"color":"azul"}',12000,3);

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.retail.user_a'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.retail.store_a'))::text,true);
set local role authenticated;
do $$declare v_sale_id uuid; retry_id uuid; case_id uuid; event_id uuid; update_key uuid:=gen_random_uuid(); denied boolean:=false; cash jsonb; begin
  v_sale_id:=public.store_create_retail_sale(current_setting('qa.retail.sale_key')::uuid,'pix',null,null,
    jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',2)));
  retry_id:=public.store_create_retail_sale(current_setting('qa.retail.sale_key')::uuid,'pix',null,null,
    jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',2)));
  if retry_id<>v_sale_id then raise exception 'retry created another retail sale'; end if;
  if (select stock_qty from public.store_products where id=current_setting('qa.retail.product')::uuid)<>6 then raise exception 'retry decremented stock twice'; end if;
  if (select total_cents from public.store_retail_sales where id=v_sale_id)<>20000 then raise exception 'sale total did not use catalog price'; end if;
  denied:=false;
  begin
    perform public.store_create_retail_sale(current_setting('qa.retail.sale_key')::uuid,'cash',null,null,
      jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',1)));
  exception when sqlstate 'P2001' then denied:=true; end;
  if not denied then raise exception 'changed retail sale retry reused the original request key'; end if;
  if (select stock_qty from public.store_products where id=current_setting('qa.retail.product')::uuid)<>6 then raise exception 'conflicting retry changed stock'; end if;
  if not exists(select 1 from public.stock_movements where retail_sale_id=v_sale_id and delta=-2 and reason='venda_direta') then raise exception 'direct sale stock movement missing'; end if;
  denied:=false;
  begin
    perform public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,
      jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.foreign_product'),'variant_id',null,'quantity',1)));
  exception when insufficient_privilege or no_data_found then denied:=true; end;
  if not denied then raise exception 'foreign store product accepted'; end if;
  denied:=false;
  begin
    perform public.store_create_retail_sale(gen_random_uuid(),'bank',null,null,
      jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',1)));
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'unsupported payment method accepted'; end if;
  denied:=false;
  begin
    perform public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,
      jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',7)));
  exception when check_violation then denied:=true; end;
  if not denied then raise exception 'sale exceeded tracked stock'; end if;
  if (select stock_qty from public.store_products where id=current_setting('qa.retail.product')::uuid)<>6 then raise exception 'failed sale changed stock'; end if;
  retry_id:=public.store_create_retail_sale(gen_random_uuid(),'credit_card',null,null,
    jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.variant_product'),'variant_id',current_setting('qa.retail.variant'),'quantity',2)));
  if (select total_cents from public.store_retail_sales where id=retry_id)<>24000 then raise exception 'variant price was not applied'; end if;
  if (select stock_qty from public.product_variants where id=current_setting('qa.retail.variant')::uuid)<>1 then raise exception 'variant stock not decremented'; end if;
  select public.store_daily_cash(current_setting('qa.retail.store_a')::uuid,(now() at time zone 'America/Sao_Paulo')::date) into cash;
  if cash->'retail_sales'->>'count'<>'2' or cash->'retail_sales'->>'amount_cents'<>'44000' then raise exception 'direct sales missing from separate cash total'; end if;
  case_id:=public.store_create_retail_aftersale_case(retry_id,
    (select id from public.store_retail_sale_items where sale_id=retry_id limit 1),gen_random_uuid(),'warranty','Synthetic warranty case');
  if public.store_create_retail_aftersale_case(retry_id,
    (select id from public.store_retail_sale_items where sale_id=retry_id limit 1),
    (select request_key from public.store_retail_aftersale_cases where id=case_id),'warranty','Synthetic warranty case')<>case_id then
    raise exception 'case retry created a duplicate';
  end if;
  denied:=false;
  begin
    perform public.store_create_retail_aftersale_case(retry_id,
      (select id from public.store_retail_sale_items where sale_id=retry_id limit 1),
      (select request_key from public.store_retail_aftersale_cases where id=case_id),'return','Changed warranty case');
  exception when sqlstate 'P2001' then denied:=true; end;
  if not denied then raise exception 'changed aftersale retry reused the original request key'; end if;
  event_id:=public.store_update_retail_aftersale_case(case_id,update_key,'reviewing','Synthetic review');
  if public.store_update_retail_aftersale_case(case_id,update_key,'reviewing','Synthetic review')<>event_id then raise exception 'case update retry duplicated event'; end if;
  denied:=false;
  begin perform public.store_update_retail_aftersale_case(case_id,update_key,'in_progress','Changed update');
  exception when sqlstate 'P2001' then denied:=true; end;
  if not denied then raise exception 'changed aftersale update retry reused the original request key'; end if;
  if event_id is null or (select status from public.store_retail_aftersale_cases where id=case_id)<>'reviewing' then raise exception 'valid case status update failed'; end if;
  denied:=false;
  begin perform public.store_update_retail_aftersale_case(case_id,gen_random_uuid(),'open','Attempt to reopen a reviewed case');
  exception when invalid_parameter_value then denied:=true; end;
  if not denied then raise exception 'invalid case transition accepted'; end if;
  if (select stock_qty from public.product_variants where id=current_setting('qa.retail.variant')::uuid)<>1 then raise exception 'aftersale case unexpectedly changed inventory'; end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
set local role service_role;
do $$declare foreign_sale uuid; denied boolean:=false;begin
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,sold_by)
  values(current_setting('qa.retail.store_b')::uuid,gen_random_uuid(),repeat('0',64),'cash',current_setting('qa.retail.user_b')::uuid)
  returning id into foreign_sale;
  begin
    insert into public.stock_movements(store_id,product_id,delta,reason,retail_sale_id,created_by)
    values(current_setting('qa.retail.store_a')::uuid,current_setting('qa.retail.product')::uuid,-1,'venda_direta',foreign_sale,current_setting('qa.retail.user_a')::uuid);
  exception when foreign_key_violation then denied:=true; end;
  if not denied then raise exception 'cross-store retail sale movement was accepted'; end if;
end$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.retail.user_b'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.retail.store_b'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false;begin
  if exists(select 1 from public.store_retail_sales where store_id=current_setting('qa.retail.store_a')::uuid) then raise exception 'foreign retail sales visible through RLS'; end if;
  begin perform public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,
    jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',1)));
  exception when insufficient_privilege or no_data_found then denied:=true; end;
  if not denied then raise exception 'foreign store product purchase accepted'; end if;
end$$;
reset role;

-- A store blocked by the canonical billing rule cannot create a direct sale through the RPC.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on,created_at)
select id,'setup',billing_start_on,1,current_date-365,now()-interval '365 days'
from public.stores where id=current_setting('qa.retail.store_a')::uuid
on conflict do nothing;
update public.store_fees set status='open',due_on=current_date-365,created_at=now()-interval '365 days',paid_at=null,paid_method=null
where store_id=current_setting('qa.retail.store_a')::uuid and kind='setup';
reset role;

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','role','authenticated','sub',current_setting('qa.retail.user_a'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.retail.store_a'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  if not public.store_billing_block(current_setting('qa.retail.store_a')::uuid) then raise exception 'billing-block fixture is not blocked'; end if;
  begin perform public.store_create_retail_sale(gen_random_uuid(),'cash',null,null,
    jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.retail.product'),'variant_id',null,'quantity',1)));
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'billing-blocked store created a direct sale'; end if;
  if (select stock_qty from public.store_products where id=current_setting('qa.retail.product')::uuid)<>6 then raise exception 'blocked sale changed stock'; end if;
end$$;
reset role;
