CREATE OR REPLACE FUNCTION public.save_store_product(p_product_id uuid, p_values jsonb, p_variants jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_id uuid;
  v_existing uuid[];
  v jsonb;
  v_new uuid;
  v_created jsonb := '[]'::jsonb;
  v_index integer := 0;
begin
  if not (select private.is_operator()) and not (select private.store_can('produtos_editar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(coalesce(p_variants, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'invalid product' using errcode = '22023';
  end if;
  if p_product_id is null then
    insert into public.store_products (store_id, created_by, kind, niche, category, name, brand, sku, barcode, unit, description,
      price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, min_stock, photo_paths, imei_tracked)
    values (v_store, (select auth.uid()), p_values->>'kind', p_values->>'niche', p_values->>'category', p_values->>'name', p_values->>'brand',
      p_values->>'sku', p_values->>'barcode', p_values->>'unit', p_values->>'description', (p_values->>'price_cents')::bigint,
      (p_values->>'cost_cents')::bigint, (p_values->>'entry_cents')::bigint, (p_values->>'installment_count')::integer,
      p_values->>'payment_frequency', p_values->'attributes', (p_values->>'track_stock')::boolean, (p_values->>'min_stock')::integer,
      array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))), coalesce((p_values->>'imei_tracked')::boolean, false))
    returning id into v_id;
  else
    update public.store_products set kind = p_values->>'kind', niche = p_values->>'niche', category = p_values->>'category',
      name = p_values->>'name', brand = p_values->>'brand', sku = p_values->>'sku', barcode = p_values->>'barcode', unit = p_values->>'unit',
      description = p_values->>'description', price_cents = (p_values->>'price_cents')::bigint, cost_cents = (p_values->>'cost_cents')::bigint,
      entry_cents = (p_values->>'entry_cents')::bigint, installment_count = (p_values->>'installment_count')::integer,
      payment_frequency = p_values->>'payment_frequency', attributes = p_values->'attributes', track_stock = (p_values->>'track_stock')::boolean,
      min_stock = (p_values->>'min_stock')::integer, photo_paths = array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))),
      imei_tracked = coalesce((p_values->>'imei_tracked')::boolean, imei_tracked), updated_at = now()
    where id = p_product_id and store_id = v_store returning id into v_id;
    if v_id is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  end if;

  select coalesce(array_agg(id), '{}') into v_existing from public.product_variants where product_id = v_id;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null and not ((v->>'id')::uuid = any (v_existing)) then
      raise exception 'variant does not belong to product' using errcode = '22023';
    end if;
  end loop;
  update public.product_variants set active = false
  where product_id = v_id and active and id <> all (coalesce(array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x where x->>'id' is not null), '{}'));
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null then
      update public.product_variants set attributes = v->'attributes', sku = v->>'sku', price_cents = (v->>'price_cents')::bigint, active = true
      where id = (v->>'id')::uuid and product_id = v_id;
    else
      insert into public.product_variants (store_id, product_id, attributes, sku, price_cents, active)
      values (v_store, v_id, v->'attributes', v->>'sku', (v->>'price_cents')::bigint, true) returning id into v_new;
      v_created := v_created || jsonb_build_object('index', v_index, 'id', v_new);
    end if;
    v_index := v_index + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'created_variants', v_created);
end $$;
