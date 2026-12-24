CREATE OR REPLACE FUNCTION public.store_network_stock(p_query text DEFAULT NULL::text, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_units uuid[];
  v_query text := nullif(left(trim(coalesce(p_query, '')), 80), '');
  v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
  v_result jsonb;
begin
  select array_agg(u.store_id) into v_units from private.network_units() u;
  if v_units is null then raise exception 'network administration required' using errcode = '42501'; end if;
  with products as (
    select coalesce(p.network_source_product_id, p.id) as key, p.id, p.store_id, p.name, p.sku, p.stock_qty, p.active
    from public.store_products p
    where p.store_id = any(v_units) and p.track_stock
  ), keys as (
    select k.key, min(k.name) filter (where k.id = k.key) as root_name, min(k.name) as any_name, min(k.sku) as sku
    from products k
    where v_query is null or k.name ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      or k.sku ilike '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    group by k.key
  ), page as (
    select * from keys order by coalesce(root_name, any_name), key limit 20 offset (v_page - 1) * 20
  )
  select jsonb_build_object(
    'page', v_page,
    'total', (select count(*) from keys),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'key', pg.key, 'name', coalesce(pg.root_name, pg.any_name), 'sku', pg.sku,
      'units', (select coalesce(jsonb_agg(jsonb_build_object('store_id', p.store_id, 'product_id', p.id, 'active', p.active,
          'stock_qty', case when exists (select 1 from public.product_variants v where v.product_id = p.id and v.active)
            then (select sum(v.stock_qty) from public.product_variants v where v.product_id = p.id and v.active) else p.stock_qty end,
          'variants', (select coalesce(jsonb_agg(jsonb_build_object('key', coalesce(v.network_source_variant_id, v.id), 'variant_id', v.id,
              'attributes', v.attributes, 'sku', v.sku, 'stock_qty', v.stock_qty) order by v.created_at, v.id), '[]'::jsonb)
            from public.product_variants v where v.product_id = p.id and v.active)
        ) order by p.store_id), '[]'::jsonb) from products p where p.key = pg.key)
    ) order by coalesce(pg.root_name, pg.any_name), pg.key) from page pg), '[]'::jsonb)
  ) into v_result;
  return v_result;
end; $$;
