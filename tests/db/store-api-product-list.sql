-- requires: store-delivery-isolation.sql

-- The catalog listing returns only the key's unit, pages with the cursor and reports stock only when it is tracked.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_key uuid;
  v_page jsonb;
  v_next jsonb;
begin
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes)
    values(v_store,gen_random_uuid(),'QA catálogo','test','cmp_test_catalogo',decode(repeat('9',64),'hex'),array['produtos:ler'])
    returning id into v_key;
  insert into public.store_products(store_id,name,price_cents,sku,track_stock,stock_qty,created_at)
    values(v_store,'Produto QA antigo',1000,'QA-LIST-1',true,7,now()-interval '2 minutes'),
          (v_store,'Produto QA novo',2000,'QA-LIST-2',false,0,now()-interval '1 minute');
  update private.store_api_runtime set environment='test';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_page:=public.list_store_api_resources(v_key,'produtos',now()-interval '1 hour',1,null,null);
  if v_page->'data'->0->>'sku' is distinct from 'QA-LIST-2' or v_page->'data'->0->'stock_qty' <> 'null'::jsonb
    or v_page->'next_position' is null then
    raise exception 'first catalog page is wrong: %', v_page;
  end if;
  v_next:=public.list_store_api_resources(v_key,'produtos',now()-interval '1 hour',1,
    (v_page->'next_position'->>'created_at')::timestamptz,(v_page->'next_position'->>'id')::uuid);
  if v_next->'data'->0->>'sku' is distinct from 'QA-LIST-1' or (v_next->'data'->0->>'stock_qty')::int is distinct from 7 then
    raise exception 'second catalog page is wrong: %', v_next;
  end if;
  if exists (select 1 from jsonb_array_elements(
      public.list_store_api_resources(v_key,'produtos','2000-01-01'::timestamptz,100,null,null)->'data') e
    join public.store_products p on p.id=(e->>'id')::uuid where p.store_id<>v_store) then
    raise exception 'catalog listing leaked another unit';
  end if;
  reset role;
end $$;
