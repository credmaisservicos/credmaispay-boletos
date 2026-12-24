CREATE OR REPLACE FUNCTION private.sales_stock_out() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_product uuid; v_variant uuid; v_track boolean;
begin
  select a.product_id, a.variant_id into v_product, v_variant from public.applications a where a.id = new.application_id;
  if v_product is null then return new; end if;
  begin
    select p.track_stock into v_track from public.store_products p where p.id = v_product for update;
    if not coalesce(v_track, false) then return new; end if;
    insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, sale_id, created_by)
    values (new.store_id, v_product, v_variant, -1, 'venda', new.id, new.created_by)
    on conflict (sale_id, reason) where sale_id is not null do nothing;
    if not found then return new; end if;
    if v_variant is not null then
      update public.product_variants set stock_qty = stock_qty - 1 where id = v_variant;
    else
      update public.store_products set stock_qty = stock_qty - 1, updated_at = now() where id = v_product;
    end if;
  exception when others then
    raise warning 'stock not updated for sale %: %', new.id, sqlerrm;
  end;
  return new;
end; $$;
