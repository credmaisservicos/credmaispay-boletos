CREATE OR REPLACE FUNCTION public.read_store_api_product(p_key_id uuid, p_sku text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_api_read_unit(p_key_id,'produtos:ler');
begin
  if p_sku is null or length(btrim(p_sku)) not between 1 and 60 or p_sku~'[[:cntrl:]]' then
    raise exception 'invalid SKU' using errcode='22023';
  end if;
  return (select jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
    'price_cents',p.price_cents,'active',p.active) from public.store_products p
    where p.store_id=v_store and lower(p.sku)=lower(btrim(p_sku)));
end;
$$;
