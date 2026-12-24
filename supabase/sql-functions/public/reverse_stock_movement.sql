CREATE OR REPLACE FUNCTION public.reverse_stock_movement(p_id uuid, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_product uuid;
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store selling access required' using errcode = '42501'; end if;
  select product_id into v_product from public.stock_movements where id=p_id and store_id=(select private.current_store_id());
  if exists(select 1 from public.store_products p where p.id=v_product and p.imei_tracked) then
    raise exception 'IMEI stock movements cannot be reversed individually' using errcode='55000';
  end if;
  return private.reverse_stock_movement(p_id,p_reason);
end; $$;
