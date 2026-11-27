-- requires: store-network-overview.sql

select set_config('qa.net.catalog_two',gen_random_uuid()::text,true);
select set_config('qa.net.catalog_source',gen_random_uuid()::text,true);
select set_config('qa.net.catalog_second',gen_random_uuid()::text,true);
select set_config('qa.net.catalog_foreign',gen_random_uuid()::text,true);
select set_config('qa.net.catalog_variant',gen_random_uuid()::text,true);
insert into public.stores(id,name,slug,parent_store_id,segment) values(current_setting('qa.net.catalog_two')::uuid,'Segunda filial QA',
  'qa-catalog-'||current_setting('qa.net.catalog_two'),current_setting('qa.net.root')::uuid,'otica');
update public.stores set segment='otica' where id in (current_setting('qa.net.root')::uuid,current_setting('qa.net.branch')::uuid);

insert into public.store_products(id,store_id,name,sku,price_cents,entry_cents,installment_count,stock_qty,niche,cost_cents,photo_paths)
values(current_setting('qa.net.catalog_source')::uuid,current_setting('qa.net.root')::uuid,'Armação QA','QANET-1',15000,1500,3,7,null,6000,
  array[current_setting('qa.net.root')||'/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text||'.webp']),
  (current_setting('qa.net.catalog_second')::uuid,current_setting('qa.net.root')::uuid,'Lente QA','QANET-2',18000,0,3,12,'otica',8000,'{}'),
  (current_setting('qa.net.catalog_foreign')::uuid,current_setting('qa.net.other')::uuid,'Loja sem vínculo','QANET-3',19000,0,3,2,'otica',7000,'{}');
insert into public.store_products(store_id,name,sku,price_cents,installment_count,niche)
values(current_setting('qa.net.catalog_two')::uuid,'Lente já cadastrada','qanet-2',18000,3,'otica');
insert into public.product_variants(id,store_id,product_id,attributes,sku,price_cents,stock_qty)
values(current_setting('qa.net.catalog_variant')::uuid,current_setting('qa.net.root')::uuid,current_setting('qa.net.catalog_source')::uuid,
  '{"cor":"Preto"}','QANET-1-P',17000,9);

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.root'))::text,true);
set local role authenticated;
do $$
declare v_branch uuid:=current_setting('qa.net.branch')::uuid; v_two uuid:=current_setting('qa.net.catalog_two')::uuid;
  v_source uuid:=current_setting('qa.net.catalog_source')::uuid; v_second uuid:=current_setting('qa.net.catalog_second')::uuid;
  v_foreign uuid:=current_setting('qa.net.catalog_foreign')::uuid; v_data jsonb;
begin
  begin
    perform public.publish_store_network_catalog(current_setting('qa.net.other')::uuid,array[v_source],false);
    raise exception 'matrix copied products to an unrelated store';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.publish_store_network_catalog(v_branch,array[v_source,v_foreign],false);
    raise exception 'matrix accepted an unrelated source product';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.publish_store_network_catalog(v_two,array[v_source,v_second],false);
    raise exception 'SKU collision overwritten a local product';
  exception when unique_violation then null;
  end;
  v_data:=public.publish_store_network_catalog(v_branch,array[v_source,v_second,v_source],false);
  if v_data is distinct from '{"created":2,"updated":0}'::jsonb then raise exception 'bulk copy was partial or doubled: %',v_data; end if;
  v_data:=public.publish_store_network_catalog(v_branch,array[v_source],false);
  if v_data is distinct from '{"created":0,"updated":1}'::jsonb then raise exception 'repeat publication duplicated the copy: %',v_data; end if;
  if public.publish_store_network_catalog(v_two,array[v_source],false) is distinct from '{"created":1,"updated":0}'::jsonb then
    raise exception 'SKU conflict kept a partial copy in the other branch';
  end if;
end;
$$;
reset role;

select set_config('qa.net.catalog_copy',id::text,true) from public.store_products
where store_id=current_setting('qa.net.branch')::uuid and network_source_product_id=current_setting('qa.net.catalog_source')::uuid;
select set_config('qa.net.catalog_other_copy',id::text,true) from public.store_products
where store_id=current_setting('qa.net.catalog_two')::uuid and network_source_product_id=current_setting('qa.net.catalog_source')::uuid;
select set_config('qa.net.catalog_variant_copy',id::text,true) from public.product_variants
where product_id=current_setting('qa.net.catalog_copy')::uuid;
do $$
declare v_copy uuid:=current_setting('qa.net.catalog_copy')::uuid; v_variant uuid:=current_setting('qa.net.catalog_variant_copy')::uuid;
begin
  if not exists(select 1 from public.store_products where id=v_copy and name='Armação QA' and price_cents=15000
    and stock_qty=0 and cost_cents is null and photo_paths='{}' and niche='otica' and not network_price_editable)
    or not exists(select 1 from public.product_variants where id=v_variant and stock_qty=0 and price_cents=17000
      and network_source_variant_id=current_setting('qa.net.catalog_variant')::uuid) then
    raise exception 'catalog copy transferred stock, cost, or photos, or did not keep the product and variant links';
  end if;
  if has_column_privilege('authenticated','public.store_products','network_price_editable','UPDATE')
    or has_column_privilege('authenticated','public.store_products','network_source_product_id','UPDATE')
    or has_column_privilege('authenticated','public.product_variants','network_source_variant_id','INSERT')
    or has_function_privilege('anon','public.publish_store_network_catalog(uuid,uuid[],boolean)','EXECUTE') then
    raise exception 'browser can forge the source or bypass the price preference';
  end if;
end;
$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
set local role authenticated;
do $$
declare v_copy uuid:=current_setting('qa.net.catalog_copy')::uuid; v_variant uuid:=current_setting('qa.net.catalog_variant_copy')::uuid;
begin
  update public.store_products set price_cents=19000 where id=current_setting('qa.net.catalog_other_copy')::uuid;
  if found then raise exception 'branch updated another branch product'; end if;
  update public.store_products set price_cents=21000 where id=current_setting('qa.net.catalog_source')::uuid;
  if found then raise exception 'branch updated the source product'; end if;
  begin
    update public.store_products set price_cents=18000,entry_cents=0 where id=v_copy;
    raise exception 'branch changed a locked base price';
  exception when sqlstate 'P0D04' then null;
  end;
  begin
    update public.product_variants set price_cents=null where id=v_variant;
    raise exception 'branch reset a locked price on the variant';
  exception when sqlstate 'P0D04' then null;
  end;
  begin
    insert into public.product_variants(store_id,product_id,price_cents)
    values(current_setting('qa.net.branch')::uuid,v_copy,20000);
    raise exception 'branch added a differently priced variant while price is locked';
  exception when sqlstate 'P0D04' then null;
  end;
  begin
    perform public.publish_store_network_catalog(current_setting('qa.net.catalog_two')::uuid,array[v_copy],true);
    raise exception 'branch can publish or unlock catalog prices';
  exception when insufficient_privilege then null;
  end;
  update public.store_products set name='Armação local QA' where id=v_copy;
  if not found or public.adjust_stock(v_copy,v_variant,3,'entrada','local')<>3 then
    raise exception 'local catalog or local stock stopped being editable';
  end if;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.root'))::text,true);
set local role authenticated;
select public.publish_store_network_catalog(current_setting('qa.net.branch')::uuid,array[current_setting('qa.net.catalog_source')::uuid],true);
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
set local role authenticated;
update public.store_products set price_cents=18000,entry_cents=2000 where id=current_setting('qa.net.catalog_copy')::uuid;
update public.product_variants set price_cents=22000 where id=current_setting('qa.net.catalog_variant_copy')::uuid;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.root'))::text,true);
set local role authenticated;
select public.publish_store_network_catalog(current_setting('qa.net.branch')::uuid,array[current_setting('qa.net.catalog_source')::uuid],true);
reset role;
do $$
begin
  if (select price_cents from public.store_products where id=current_setting('qa.net.catalog_copy')::uuid) is distinct from 18000::bigint
    or (select price_cents from public.product_variants where id=current_setting('qa.net.catalog_variant_copy')::uuid) is distinct from 22000::bigint then
    raise exception 'editable copy did not keep local prices on republication';
  end if;
end;
$$;

set local role authenticated;
update public.store_products set price_cents=15700 where id=current_setting('qa.net.catalog_source')::uuid;
update public.product_variants set price_cents=18700 where id=current_setting('qa.net.catalog_variant')::uuid;
select public.publish_store_network_catalog(current_setting('qa.net.branch')::uuid,array[current_setting('qa.net.catalog_source')::uuid],false);
reset role;
do $$
begin
  if not exists(select 1 from public.store_products where id=current_setting('qa.net.catalog_copy')::uuid and name='Armação local QA'
      and price_cents=15700 and entry_cents=1500 and not network_price_editable)
    or not exists(select 1 from public.product_variants where id=current_setting('qa.net.catalog_variant_copy')::uuid and stock_qty=3 and price_cents=18700)
    or (select price_cents from public.store_products where id=current_setting('qa.net.catalog_other_copy')::uuid) is distinct from 15000::bigint
    or not exists(select 1 from public.audit_events where store_id=current_setting('qa.net.root')::uuid and event_type='product.network_published'
      and details->>'branch_id'=current_setting('qa.net.branch')) then
    raise exception 'price reapplication touched local data or another branch, or lacked audit';
  end if;
end;
$$;
