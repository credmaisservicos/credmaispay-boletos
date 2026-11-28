-- requires: store-modules.sql
do $$
declare
  v_a uuid := current_setting('qa.sm.store_a')::uuid;
  v_b uuid := current_setting('qa.sm.store_b')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_other uuid := current_setting('qa.sm.user_b')::uuid;
  v_staff uuid := current_setting('qa.sm.cashier')::uuid;
  v_tire uuid;
  v_result jsonb;
  v_started timestamptz;
begin
  insert into public.store_products(store_id,name,price_cents,created_by)
  select v_a,'Produto QA catálogo ' || lpad(n::text,5,'0'),1000+n,v_owner
  from generate_series(1,20021) n;
  insert into public.store_products(store_id,name,niche,category,price_cents,track_stock,stock_qty,min_stock,attributes,created_by)
  values(v_a,'Pneu QA %_ compatível','pneus','Pneu QA',19900,true,100,5,
    '{"medida_pneu":"205/55 R16","aplicacao":"Passeio"}'::jsonb,v_owner) returning id into v_tire;
  insert into public.product_variants(store_id,product_id,stock_qty,price_cents,active)
  values (v_a,v_tire,2,null,true),(v_a,v_tire,3,20500,true),(v_a,v_tire,900,null,false);
  insert into public.store_products(store_id,name,price_cents,created_by)
  values(v_b,'Vitrine QA outra unidade',12000,v_other);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_a)::text,true);
  set local role authenticated;
  v_started := clock_timestamp();
  v_result := public.store_catalog_page(p_page=>1000,p_query=>'PRODUTO QA CATÁLOGO');
  raise notice 'Página final de 20.021 registros em % ms',round(extract(epoch from clock_timestamp()-v_started)*1000);
  if v_result->>'filtered_count' <> '20021' or v_result->>'page' <> '835' or jsonb_array_length(v_result->'rows') <> 5
    or v_result->'rows'->4->>'name' <> 'Produto QA catálogo 20021' then
    raise exception 'catalog page did not reach the rows above 20,000';
  end if;
  if (public.store_catalog_page(p_query=>repeat('İ',80))->>'filtered_count')::int <> 0 then
    raise exception 'valid Unicode query did not preserve the catalog boundary';
  end if;
  v_result := public.store_catalog_page(p_filter=>'baixo',p_query=>'%_',p_measure=>'20555R16',p_application=>'Passeio',p_sort=>'estoque');
  if v_result->>'filtered_count' <> '1' or v_result->'rows'->0->>'stock' <> '5'
    or v_result->'rows'->0->>'variant_prices' <> 'true' or v_result->'rows'->0->>'has_variants' <> 'true'
    or (v_result->'rows'->0 ? 'barcode') then
    raise exception 'literal search, tire filters or active variant stock failed';
  end if;
  if (public.store_catalog_page(p_query=>'Vitrine QA outra unidade')->>'filtered_count')::int <> 0 then
    raise exception 'catalog read returned a row from another unit';
  end if;
  reset role;

  update public.user_memberships set staff_permissions='{"produtos_ler":true,"estoque_ler":false}' where user_id=v_staff;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  v_result := public.store_catalog_page(p_query=>'%_');
  if v_result->'rows'->0->>'stock' <> '0' or v_result->'rows'->0->>'min_stock' <> '0'
    or v_result->'totals'->>'low' <> '0' then
    raise exception 'catalog leaked stock data to an employee without stock access';
  end if;
  begin
    perform public.store_catalog_page(p_sort=>'estoque');
    raise exception 'employee sorted by inaccessible stock';
  exception when insufficient_privilege then null;
  end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.store_catalog_page();
    raise exception 'foreign unit header accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_b)::text,true);
  v_result := public.store_catalog_page(p_query=>'Vitrine QA outra unidade');
  if v_result->>'filtered_count' <> '1' then raise exception 'own unit was denied'; end if;
  reset role;
end;
$$;
