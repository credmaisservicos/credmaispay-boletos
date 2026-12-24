CREATE OR REPLACE FUNCTION private.sales_stock_return() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_out public.stock_movements;
begin
  select * into v_out from public.stock_movements m where m.sale_id = new.id and m.reason = 'venda';
  if not found then return new; end if;
  begin
    perform 1 from public.store_products p where p.id = v_out.product_id for update;
    insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, sale_id, created_by)
    values (v_out.store_id, v_out.product_id, v_out.variant_id, 1, 'cancelamento', new.id, (select auth.uid()))
    on conflict (sale_id, reason) where sale_id is not null do nothing;
    if not found then return new; end if;
    if v_out.variant_id is not null then
      update public.product_variants set stock_qty = stock_qty + 1 where id = v_out.variant_id;
    else
      update public.store_products set stock_qty = stock_qty + 1, updated_at = now() where id = v_out.product_id;
    end if;
  exception when others then
    raise warning 'stock not returned for sale %: %', new.id, sqlerrm;
  end;
  return new;
end; $$;
