CREATE OR REPLACE FUNCTION private.guard_imei_stock_transfer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.store_products p where p.id in (new.from_product_id,new.to_product_id) and p.imei_tracked) then
    raise exception 'IMEI tracked devices cannot use quantity-only stock transfers' using errcode='55000';
  end if;
  return new;
end; $$;
