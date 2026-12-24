CREATE OR REPLACE FUNCTION public.create_stock_transfer(p_from uuid, p_to uuid, p_product_key uuid, p_variant_key uuid, p_quantity integer, p_note text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_from_product uuid; v_to_product uuid; v_from_variant uuid; v_to_variant uuid;
  v_available integer; v_id uuid; v_note text := nullif(left(trim(coalesce(p_note, '')), 280), '');
begin
  if not exists (select 1 from private.network_units() u where u.store_id = p_from)
    or not exists (select 1 from private.network_units() u where u.store_id = p_to) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if p_from = p_to or p_quantity is null or p_quantity not between 1 and 10000 then raise exception 'invalid transfer' using errcode = '22023'; end if;

  -- Both product rows in one ordered lock, so sends in opposite directions never deadlock.
  perform 1 from public.store_products p
  where p.store_id in (p_from, p_to) and coalesce(p.network_source_product_id, p.id) = p_product_key order by p.id for update;
  select p.id into v_from_product from public.store_products p
  where p.store_id = p_from and p.track_stock and coalesce(p.network_source_product_id, p.id) = p_product_key;
  select p.id into v_to_product from public.store_products p
  where p.store_id = p_to and p.track_stock and coalesce(p.network_source_product_id, p.id) = p_product_key;
  if v_from_product is null or v_to_product is null then raise exception 'product not in both units' using errcode = 'P0002'; end if;

  if p_variant_key is null then
    if exists (select 1 from public.product_variants v where v.product_id in (v_from_product, v_to_product) and v.active) then
      raise exception 'variant required' using errcode = '22023';
    end if;
    select stock_qty into v_available from public.store_products where id = v_from_product;
  else
    select v.id, v.stock_qty into v_from_variant, v_available from public.product_variants v
    where v.product_id = v_from_product and v.active and coalesce(v.network_source_variant_id, v.id) = p_variant_key for update;
    select v.id into v_to_variant from public.product_variants v
    where v.product_id = v_to_product and v.active and coalesce(v.network_source_variant_id, v.id) = p_variant_key for update;
    if v_from_variant is null or v_to_variant is null then raise exception 'variant not in both units' using errcode = 'P0002'; end if;
  end if;
  if v_available < p_quantity then raise exception 'insufficient stock' using errcode = '22023'; end if;

  insert into public.stock_transfers(from_store_id, to_store_id, from_product_id, from_variant_id, to_product_id, to_variant_id, quantity, note, created_by)
  values (p_from, p_to, v_from_product, v_from_variant, v_to_product, v_to_variant, p_quantity, v_note, (select auth.uid()))
  returning id into v_id;
  perform private.transfer_stock_move(p_from, v_from_product, v_from_variant, -p_quantity, 'transferencia_saida', v_id);
  insert into public.audit_events(store_id, actor_id, event_type, details) values
    (p_from, (select auth.uid()), 'stock.transfer_sent', jsonb_build_object('transfer_id', v_id, 'to_store_id', p_to, 'quantity', p_quantity)),
    (p_to, (select auth.uid()), 'stock.transfer_incoming', jsonb_build_object('transfer_id', v_id, 'from_store_id', p_from, 'quantity', p_quantity));
  return v_id;
end; $$;
