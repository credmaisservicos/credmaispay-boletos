-- requires: store-delivery-isolation.sql

-- Imports create services without stock control, update them by SKU and never switch product and service.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_actor uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_job uuid;
  v_result jsonb;
  v_item public.store_products;
begin
  v_job:=private.stage_store_product_import(v_store,v_actor,
    '[{"name":"Instalação QA","sku":"QA-SRV-1","price_cents":5000,"kind":"service"},{"name":"Peça QA","sku":"QA-PRD-1","price_cents":7000}]','fill_missing','api');
  v_result:=private.apply_store_product_import_for_unit(v_store,v_actor,v_job);
  if (v_result->>'created')::int<>2 then raise exception 'services were not imported: %', v_result; end if;
  select * into v_item from public.store_products where store_id=v_store and sku='QA-SRV-1';
  if v_item.kind<>'service' or v_item.track_stock then raise exception 'service created with the wrong kind or stock'; end if;
  if (select kind from public.store_products where store_id=v_store and sku='QA-PRD-1')<>'product' then
    raise exception 'default kind is not product';
  end if;

  v_job:=private.stage_store_product_import(v_store,v_actor,'[{"sku":"QA-SRV-1","price_cents":5500}]','overwrite','api');
  v_result:=private.apply_store_product_import_for_unit(v_store,v_actor,v_job);
  if (v_result->>'updated')::int<>1 or (select price_cents from public.store_products where store_id=v_store and sku='QA-SRV-1')<>5500 then
    raise exception 'service was not updated: %', v_result;
  end if;

  v_job:=private.stage_store_product_import(v_store,v_actor,
    '[{"sku":"QA-PRD-1","kind":"service"},{"sku":"QA-X","name":"Item QA","price_cents":100,"kind":"kit"}]','overwrite','api');
  if (select array_agg(error_codes[1] order by row_number) from public.import_rows where job_id=v_job)<>array['kind_mismatch','invalid_fields'] then
    raise exception 'kind change or invalid kind was accepted';
  end if;
end $$;
