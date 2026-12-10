-- Tests application-level IMEI uniqueness, scoped product setup, reservation, release and sale lifecycle.
-- requires: audit-fixes.sql
do $$declare k text; begin
  foreach k in array array['store','owner','customer','product','unit','app1','app2','sale'] loop
    perform set_config('qa.imei.'||k,gen_random_uuid()::text,true);
  end loop;
end$$;
insert into auth.users(id,email) values(current_setting('qa.imei.owner')::uuid,'imei-owner@example.invalid');
insert into public.stores(id,name,slug,segment) values(current_setting('qa.imei.store')::uuid,'Cellular IMEI QA','imei-'||current_setting('qa.imei.store'),'celulares');
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.imei.owner')::uuid,current_setting('qa.imei.store')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.imei.customer')::uuid,current_setting('qa.imei.store')::uuid,'Cliente IMEI QA','19100000146','','',current_setting('qa.imei.owner')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.imei.owner'))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.imei.store'))::text,true);
set local role authenticated;
do $$declare r jsonb; v_product uuid; v_unit uuid; failed boolean:=false; begin
  r:=public.save_store_product(null,jsonb_build_object('kind','product','niche','celulares','category','Smartphone','name','Celular IMEI QA',
    'brand','QA','sku',null,'barcode',null,'unit','un','description',null,'price_cents',100000,'cost_cents',null,'entry_cents',0,
    'installment_count',6,'payment_frequency','monthly','attributes','{}'::jsonb,'track_stock',true,'imei_tracked',true,'min_stock',0,'photo_paths','[]'::jsonb),'[]'::jsonb);
  v_product:=(r->>'id')::uuid;
  v_unit:=public.register_store_phone_unit(v_product,null,'490154203237518',null);
  perform set_config('qa.imei.product',v_product::text,true); perform set_config('qa.imei.unit',v_unit::text,true);
  if (select stock_qty from public.store_products where id=v_product)<>1 then raise exception 'IMEI registration did not add one stock unit'; end if;
  begin perform public.register_store_phone_unit(v_product,null,'490154203237518',null); exception when unique_violation then failed:=true; end;
  if not failed then raise exception 'duplicate IMEI accepted'; end if;
  failed:=false;
  begin perform public.register_store_phone_unit(v_product,null,'123',null); exception when invalid_parameter_value then failed:=true; end;
  if not failed then raise exception 'invalid IMEI format accepted'; end if;
end$$;
reset role;

do $$declare denied boolean:=false; begin
  begin
    insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,sold_by)
    values(current_setting('qa.imei.store')::uuid,gen_random_uuid(),repeat('a',64),'cash',current_setting('qa.imei.owner')::uuid);
  exception when sqlstate '55000' then denied:=true; end;
  if not denied then raise exception 'cellular store accepted a cash retail sale'; end if;
  if exists(select 1 from public.store_retail_sales where store_id=current_setting('qa.imei.store')::uuid) then
    raise exception 'rejected cellular cash sale was persisted'; end if;
end$$;

insert into public.applications(id,request_key,store_id,customer_id,product_id,proposed_sale_amount_cents,proposed_entry_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values
  (current_setting('qa.imei.app1')::uuid,gen_random_uuid(),current_setting('qa.imei.store')::uuid,current_setting('qa.imei.customer')::uuid,
   current_setting('qa.imei.product')::uuid,100000,0,6,20000,current_date+30,current_setting('qa.imei.owner')::uuid,now()),
  (current_setting('qa.imei.app2')::uuid,gen_random_uuid(),current_setting('qa.imei.store')::uuid,current_setting('qa.imei.customer')::uuid,
   current_setting('qa.imei.product')::uuid,100000,0,6,20000,current_date+30,current_setting('qa.imei.owner')::uuid,now());

set local role authenticated;
do $$begin
  perform public.set_application_phone_unit(current_setting('qa.imei.app1')::uuid,current_setting('qa.imei.unit')::uuid);
  perform public.set_application_phone_unit(current_setting('qa.imei.app2')::uuid,current_setting('qa.imei.unit')::uuid);
end$$;
reset role;
update public.applications set status='submitted' where id=current_setting('qa.imei.app1')::uuid;
do $$declare failed boolean:=false; begin
  begin update public.applications set status='submitted' where id=current_setting('qa.imei.app2')::uuid;
  exception when sqlstate 'P0I02' then failed:=true; end;
  if not failed then raise exception 'two submitted applications reserved the same device'; end if;
end$$;
do $$begin
  if (select reserved_application_id from public.store_phone_units where id=current_setting('qa.imei.unit')::uuid)<>current_setting('qa.imei.app1')::uuid then
    raise exception 'submitted application did not reserve the device'; end if;
end$$;
update public.applications set status='rejected' where id=current_setting('qa.imei.app1')::uuid;
do $$begin
  if (select reserved_application_id from public.store_phone_units where id=current_setting('qa.imei.unit')::uuid) is not null then
    raise exception 'rejection did not release the device'; end if;
end$$;
update public.applications set product_id=null,variant_id=null where id=current_setting('qa.imei.app1')::uuid;
do $$begin
  if (select phone_unit_id from public.applications where id=current_setting('qa.imei.app1')::uuid) is not null then
    raise exception 'changing a product left a mismatched IMEI link'; end if;
end$$;

set local role authenticated;
select public.set_application_phone_unit(current_setting('qa.imei.app2')::uuid,current_setting('qa.imei.unit')::uuid);
reset role;
update public.applications set status='submitted' where id=current_setting('qa.imei.app2')::uuid;
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
values(current_setting('qa.imei.sale')::uuid,current_setting('qa.imei.store')::uuid,current_setting('qa.imei.app2')::uuid,
  100000,0,6,20000,120000,current_setting('qa.imei.owner')::uuid);
set constraints all immediate;
do $$begin
  if (select sale_id from public.store_phone_units where id=current_setting('qa.imei.unit')::uuid)<>current_setting('qa.imei.sale')::uuid then
    raise exception 'completed credit sale did not bind the reserved device'; end if;
  if (select stock_qty from public.store_products where id=current_setting('qa.imei.product')::uuid)<>0 then
    raise exception 'completed sale did not remove one unit from stock'; end if;
end$$;
update public.sales set cancellation_pending_at=now() where id=current_setting('qa.imei.sale')::uuid;
update public.sales set status='cancelled' where id=current_setting('qa.imei.sale')::uuid;
do $$begin
  if (select sale_id from public.store_phone_units where id=current_setting('qa.imei.unit')::uuid) is not null
    or (select stock_qty from public.store_products where id=current_setting('qa.imei.product')::uuid)<>1 then
    raise exception 'sale cancellation did not restore the reserved device and stock'; end if;
end$$;

-- The same product configuration is rejected outside the cellular segment.
do $$declare v_store uuid:=gen_random_uuid(); v_failed boolean:=false; begin
  insert into public.stores(id,name,slug,segment) values(v_store,'Other niche IMEI QA','other-imei-'||v_store,'outro');
  begin
    insert into public.store_products(store_id,kind,niche,category,name,price_cents,entry_cents,installment_count,payment_frequency,imei_tracked,track_stock)
    values(v_store,'product','celulares','Smartphone','Wrong niche phone',100,0,1,'monthly',true,true);
  exception when invalid_parameter_value then v_failed:=true; end;
  if not v_failed then raise exception 'IMEI control enabled outside the cellular segment'; end if;
end$$;
