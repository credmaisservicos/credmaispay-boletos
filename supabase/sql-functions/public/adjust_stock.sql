CREATE OR REPLACE FUNCTION public.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.store_can('estoque_movimentar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if exists(select 1 from public.store_products p where p.id=p_product_id and p.store_id=(select private.current_store_id()) and p.imei_tracked) then
    raise exception 'manage this stock by registering or reserving each IMEI' using errcode='55000';
  end if;
  return private.adjust_stock(p_product_id,p_variant_id,p_delta,p_reason,p_note);
end; $$;
