CREATE OR REPLACE FUNCTION private.can_change_network_product_price(p_product public.store_products) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select p_product.network_source_product_id is null or p_product.network_price_editable or exists (
    select 1 from public.store_products source
    where source.id=p_product.network_source_product_id and source.store_id=(select private.network_root_id())
      and source.store_id=(select private.current_store_id())
  );
$$;
