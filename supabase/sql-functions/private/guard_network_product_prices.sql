CREATE OR REPLACE FUNCTION private.guard_network_product_prices() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_product public.store_products;
begin
  if tg_table_name='store_products' then
    v_product:=old;
  else
    if tg_op='INSERT' then
      if new.price_cents is null then return new; end if;
    elsif new.price_cents is not distinct from old.price_cents then return new;
    end if;
    select * into v_product from public.store_products where id=new.product_id and store_id=new.store_id for share;
  end if;
  if not private.can_change_network_product_price(v_product) then
    raise exception 'network product price locked' using errcode='P0D04';
  end if;
  return new;
end;
$$;
