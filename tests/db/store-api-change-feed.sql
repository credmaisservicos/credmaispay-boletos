-- requires: store-delivery-isolation.sql

-- Updates stamp updated_at, the change feed returns them oldest first, resumes after its cursor and waits 60 seconds.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_customer uuid:=current_setting('qa.delivery.customer_a')::uuid;
  v_key uuid;
  v_page jsonb;
  v_product uuid;
begin
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes)
    values(v_store,gen_random_uuid(),'QA alterações','test','cmp_test_alteraco',decode(repeat('5',64),'hex'),array['produtos:ler','clientes:ler'])
    returning id into v_key;
  insert into public.store_products(store_id,name,price_cents,sku,created_at,updated_at)
    values(v_store,'Produto antigo QA',1000,'QA-OLD',now()-interval '30 days',now()-interval '30 days') returning id into v_product;
  update public.store_products set price_cents=1200 where id=v_product;
  if (select updated_at from public.store_products where id=v_product)<>now() then raise exception 'product update was not stamped'; end if;
  update public.customers set full_name='Delivery A alterado' where id=v_customer;
  if (select updated_at from public.customers where id=v_customer)<>now() then raise exception 'customer update was not stamped'; end if;

  -- Pretend the changes happened two minutes ago so they are past the 60-second settling window.
  alter table public.store_products disable trigger zz_touch_updated_at;
  update public.store_products set updated_at=now()-interval '2 minutes' where id=v_product;
  alter table public.store_products enable trigger zz_touch_updated_at;
  update private.store_api_runtime set environment='test';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;

  v_page:=public.list_store_api_changes(v_key,'produtos',now()-interval '1 day',100,null,null);
  if not exists (select 1 from jsonb_array_elements(v_page->'data') e where e->>'sku'='QA-OLD' and (e->>'price_cents')::int=1200) then
    raise exception 'old product changed today is missing from the feed: %', v_page;
  end if;
  v_page:=public.list_store_api_changes(v_key,'produtos',now()-interval '1 day',100,
    (v_page->'next_position'->>'created_at')::timestamptz,(v_page->'next_position'->>'id')::uuid);
  if jsonb_array_length(v_page->'data')<>0 or v_page->>'next_position' is not null then
    raise exception 'feed repeated records after its cursor: %', v_page;
  end if;
  v_page:=public.list_store_api_changes(v_key,'clientes',now()-interval '1 day',100,null,null);
  if exists (select 1 from jsonb_array_elements(v_page->'data') e where (e->>'id')::uuid=v_customer) then
    raise exception 'a change younger than 60 seconds was served';
  end if;
  begin
    perform public.list_store_api_changes(v_key,'parcelas',now()-interval '1 day',100,null,null);
    raise exception 'feed served a resource without its scope';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
