CREATE OR REPLACE FUNCTION public.manage_catalog_product(p_id uuid, p_action text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.store_products; v_id uuid := p_id;
begin
  if not (select private.store_can('produtos_editar')) then raise exception 'store admin required' using errcode = '42501'; end if;
  select * into v from public.store_products where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'product access denied' using errcode = '42501'; end if;
  if p_action = 'delete' then
    if v.stock_qty <> 0 or exists(select 1 from public.applications where product_id = p_id)
      or exists(select 1 from public.stock_movements where product_id = p_id)
      or exists(select 1 from public.product_variants where product_id = p_id and stock_qty <> 0) then
      raise exception 'product has history; deactivate instead' using errcode = '55000'; end if;
    delete from public.product_variants where product_id = p_id;
    delete from public.store_products where id = p_id;
  elsif p_action = 'duplicate' then
    insert into public.store_products (store_id, name, price_cents, entry_cents, installment_count, payment_frequency, active, created_by,
      kind, niche, category, brand, description, cost_cents, unit, attributes, track_stock, min_stock)
    values (v.store_id, left(v.name,110) || ' (cópia)', v.price_cents, v.entry_cents, v.installment_count, v.payment_frequency, false, (select auth.uid()),
      v.kind, v.niche, v.category, v.brand, v.description, v.cost_cents, v.unit, v.attributes, v.track_stock, v.min_stock) returning id into v_id;
    insert into public.product_variants(store_id, product_id, attributes, price_cents, active)
      select store_id, v_id, attributes, price_cents, true from public.product_variants where product_id = p_id and active;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'product.' || p_action, jsonb_build_object('product_id',p_id,'new_product_id',v_id));
  return v_id;
end; $$;
