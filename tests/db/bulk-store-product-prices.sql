-- requires: store-network-catalog.sql

select set_config('qa.net.price_a',gen_random_uuid()::text,true);
select set_config('qa.net.price_b',gen_random_uuid()::text,true);
insert into public.store_products(id,store_id,name,price_cents,entry_cents,installment_count,niche)
values(current_setting('qa.net.price_a')::uuid,current_setting('qa.net.branch')::uuid,'Item A QA',10001,500,3,'otica'),
  (current_setting('qa.net.price_b')::uuid,current_setting('qa.net.branch')::uuid,'Item B QA',10000,9900,3,'otica');

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.net.branch'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.local'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_a uuid:=current_setting('qa.net.price_a')::uuid; v_b uuid:=current_setting('qa.net.price_b')::uuid;
  v_a_item jsonb:=jsonb_build_object('id',v_a,'expected_cents',10001);
  v_b_item jsonb:=jsonb_build_object('id',v_b,'expected_cents',10000);
  v_valid jsonb:=jsonb_build_array(v_a_item,v_b_item); v_result jsonb;
begin
  begin
    perform public.adjust_store_product_prices(125,jsonb_build_array(v_a_item,v_a_item));
    raise exception 'duplicate selection was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.adjust_store_product_prices(125,jsonb_build_array(v_a_item,
      jsonb_build_object('id',current_setting('qa.net.catalog_source'),'expected_cents',15700)));
    raise exception 'a price outside the active unit was adjusted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.adjust_store_product_prices(125,jsonb_build_array(v_a_item,
      jsonb_build_object('id',current_setting('qa.net.catalog_copy'),'expected_cents',15700)));
    raise exception 'the matrix price lock was ignored';
  exception when sqlstate 'P0D04' then null;
  end;
  begin
    perform public.adjust_store_product_prices(125,jsonb_build_array(v_a_item,v_b_item||'{"expected_cents":9999}'));
    raise exception 'stale preview updated the catalog';
  exception when sqlstate 'P0D05' then null;
  end;
  begin
    perform public.adjust_store_product_prices(-200,v_valid);
    raise exception 'price below the entry was accepted';
  exception when invalid_parameter_value then null;
  end;
  if (select price_cents from public.store_products where id=v_a) is distinct from 10001::bigint
    or (select price_cents from public.store_products where id=v_b) is distinct from 10000::bigint then
    raise exception 'failed batches left a partial adjustment';
  end if;
  v_result:=public.adjust_store_product_prices(125,v_valid);
  if v_result is distinct from '{"updated":2}'::jsonb
    or not exists(select 1 from public.store_products where id=v_a and price_cents=10126 and entry_cents=500)
    or not exists(select 1 from public.store_products where id=v_b and price_cents=10125 and entry_cents=9900) then
    raise exception 'exact batch prices or existing entry changed unexpectedly';
  end if;
  begin
    perform public.adjust_store_product_prices(125,v_valid);
    raise exception 'replayed preview applied the percentage twice';
  exception when sqlstate 'P0D05' then null;
  end;
end;
$$;
reset role;

do $$
declare v_branch uuid:=current_setting('qa.net.branch')::uuid;
begin
  if (select count(*) from public.audit_events where store_id=v_branch and event_type='product.bulk_prices_adjusted')<>1
    or not exists(select 1 from public.audit_events where store_id=v_branch and actor_id=current_setting('qa.net.local')::uuid
      and event_type='product.bulk_prices_adjusted' and details->>'adjustment_bps'='125'
      and details->'changes' @> jsonb_build_array(jsonb_build_object('product_id',current_setting('qa.net.price_a'),'before_cents',10001,'after_cents',10126),
        jsonb_build_object('product_id',current_setting('qa.net.price_b'),'before_cents',10000,'after_cents',10125))) then
    raise exception 'bulk adjustment audit omitted the exact before and after values';
  end if;
  if (select price_cents from public.product_variants where id=current_setting('qa.net.catalog_variant_copy')::uuid) is distinct from 18700::bigint
    or has_function_privilege('anon','public.adjust_store_product_prices(integer,jsonb)','EXECUTE') then
    raise exception 'variant price changed or anonymous actor can adjust prices';
  end if;
end;
$$;
