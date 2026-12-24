CREATE OR REPLACE FUNCTION private.transfer_stock_move(p_store uuid, p_product uuid, p_variant uuid, p_delta integer, p_reason text, p_transfer uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_qty integer;
begin
  if p_variant is null then
    update public.store_products set stock_qty = stock_qty + p_delta, updated_at = now()
    where id = p_product and store_id = p_store returning stock_qty into v_qty;
  else
    update public.product_variants set stock_qty = stock_qty + p_delta
    where id = p_variant and product_id = p_product and store_id = p_store returning stock_qty into v_qty;
  end if;
  if not found then raise exception 'product not available for stock' using errcode = 'P0002'; end if;
  insert into public.stock_movements(store_id, product_id, variant_id, delta, reason, note, created_by, transfer_id)
  values (p_store, p_product, p_variant, p_delta, p_reason, null, (select auth.uid()), p_transfer);
  return v_qty;
end; $$;
