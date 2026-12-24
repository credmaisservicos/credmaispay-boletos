CREATE OR REPLACE FUNCTION private.adjust_stock(p_product_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_track boolean;
  v_qty integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_store is null or not (select private.store_can('estoque_movimentar')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('entrada', 'ajuste', 'perda', 'devolucao') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100000
    or (p_reason in ('entrada', 'devolucao') and p_delta < 0) or (p_reason = 'perda' and p_delta > 0) then
    raise exception 'invalid quantity' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 280 then raise exception 'note too long' using errcode = '22023'; end if;

  select p.track_stock into v_track from public.store_products p
  where p.id = p_product_id and p.store_id = v_store for update;
  if not found then raise exception 'product not found' using errcode = 'P0002'; end if;
  if not v_track then raise exception 'stock not tracked' using errcode = '22023'; end if;

  if p_variant_id is null then
    if exists (select 1 from public.product_variants v where v.product_id = p_product_id and v.active) then
      raise exception 'variant required' using errcode = '22023';
    end if;
    update public.store_products set stock_qty = stock_qty + p_delta, updated_at = now()
    where id = p_product_id returning stock_qty into v_qty;
  else
    update public.product_variants set stock_qty = stock_qty + p_delta
    where id = p_variant_id and product_id = p_product_id and store_id = v_store returning stock_qty into v_qty;
    if not found then raise exception 'variant not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.stock_movements (store_id, product_id, variant_id, delta, reason, note, created_by)
  values (v_store, p_product_id, p_variant_id, p_delta, p_reason, v_note, (select auth.uid()));
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'stock.adjusted', jsonb_build_object('product_id', p_product_id, 'variant_id', p_variant_id,
    'delta', p_delta, 'reason', p_reason, 'stock_qty', v_qty));
  return v_qty;
end; $$;
