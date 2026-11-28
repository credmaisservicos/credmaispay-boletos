-- requires: store-modules.sql
do $$
declare
  v_a uuid := current_setting('qa.sm.store_a')::uuid;
  v_b uuid := current_setting('qa.sm.store_b')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_other uuid := current_setting('qa.sm.user_b')::uuid;
  v_cashier uuid := current_setting('qa.sm.cashier')::uuid;
  v_product uuid;
  v_variant uuid;
  v_foreign uuid;
  v_result jsonb;
begin
  insert into public.store_products(store_id,name,price_cents,created_by)
  select v_a,'Item de balcão ' || lpad(n::text,5,'0'),3000,v_owner from generate_series(1,20021) n;
  insert into public.store_products(store_id,name,sku,barcode,price_cents,track_stock,created_by)
  values(v_a,'Árvore especial QA','ARV-QA','789-1234567890',2000,true,v_owner) returning id into v_product;
  insert into public.store_products(store_id,name,barcode,price_cents,created_by)
  values(v_a,'Outra árvore QA','789-1234567890',3000,v_owner);
  insert into public.product_variants(store_id,product_id,sku,attributes,price_cents,stock_qty)
  values(v_a,v_product,'IMEI-QA-001','{"cor":"Azul céu"}',2400,3) returning id into v_variant;
  insert into public.product_variants(store_id,product_id,sku,attributes,active)
  values(v_a,v_product,'INATIVO-QA','{"cor":"Cinza"}',false);
  insert into public.store_products(store_id,name,sku,price_cents,created_by)
  values(v_b,'Outro depósito QA','OUTRO-DEPOSITO-QA',3000,v_other) returning id into v_foreign;

  update public.user_memberships set staff_permissions='{"caixa_lancar":true,"vendas_concluir":false}' where user_id=v_cashier;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_cashier,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_a)::text,true);
  set local role authenticated;
  v_result := public.store_retail_catalog('item de balcao',1669);
  if jsonb_array_length(v_result->'matches')<>5 or v_result->>'hasMore'<>'false'
    or v_result->'matches'->4->>'name' is distinct from 'Item de balcão 20021' then
    raise exception 'retail catalog lost rows above 20,000 or did not follow the stable order';
  end if;
  v_result := public.store_retail_catalog();
  if jsonb_array_length(v_result->'matches')<>12 or v_result->>'hasMore'<>'true' then
    raise exception 'initial browse page is not bounded';
  end if;
  v_result := public.store_retail_catalog('imeiqa001');
  if jsonb_array_length(v_result->'matches')<>1 or v_result->'matches'->0->>'exact'<>'true'
    or v_result->'matches'->0->'variant'->>'id' is distinct from v_variant::text then
    raise exception 'scanner did not resolve the normalized exact variant';
  end if;
  v_result := public.store_retail_catalog('azul ceu');
  if v_result->'matches'->0->'variant'->>'id' is distinct from v_variant::text then
    raise exception 'retail catalog did not search normalized attributes';
  end if;
  v_result := public.store_retail_catalog('7891234567890');
  if jsonb_array_length(v_result->'matches')<>2 or v_result->'matches'->1->>'exact'<>'true' then
    raise exception 'retail catalog lost ambiguity across duplicate barcodes';
  end if;
  v_result := public.store_retail_catalog(p_product_id=>v_product);
  if jsonb_array_length(v_result->'variants')<>1 or v_result->'variants'->0->>'id' is distinct from v_variant::text
    or v_result->'variants'->0->>'stock_qty'<>'3' then
    raise exception 'retail product detail lost active variant or stock';
  end if;
  if public.store_retail_catalog(p_product_id=>v_foreign) is not null
    or jsonb_array_length(public.store_retail_catalog('outro deposito')->'matches')<>0
    or jsonb_array_length(public.store_retail_catalog('inativo-qa')->'matches')<>0 then
    raise exception 'retail catalog disclosed an inactive variant or another unit';
  end if;
  reset role;

  update public.user_memberships set staff_permissions='{"produtos_ler":true,"caixa_lancar":false}' where user_id=v_cashier;
  set local role authenticated;
  begin
    perform public.store_retail_catalog();
    raise exception 'catalog-only staff was granted checkout lookup';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.store_retail_catalog();
    raise exception 'foreign unit header was accepted';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;
