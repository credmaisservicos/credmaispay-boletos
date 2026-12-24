CREATE OR REPLACE FUNCTION private.reverse_stock_movement(p_id uuid, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.stock_movements; v_qty integer; v_new integer;
begin
  if not (select private.store_can('vender')) or (select private.current_store_id()) is null then raise exception 'store selling access required' using errcode = '42501'; end if;
  -- Product first, as in sale/adjust_stock; then movement. All stock writers serialize on this product.
  perform 1 from public.store_products p where p.id = (select m.product_id from public.stock_movements m where m.id = p_id and m.store_id = (select private.current_store_id())) for update;
  select * into v from public.stock_movements where id = p_id and store_id = (select private.current_store_id()) for update;
  if not found then raise exception 'movement access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'reason required' using errcode = '22023'; end if;
  if v.sale_id is not null or v.retail_sale_id is not null or v.transfer_id is not null or v.reversal_of is not null
    or exists(select 1 from public.stock_movements where reversal_of = v.id) then
    raise exception 'movement cannot be reversed' using errcode = '55000'; end if;
  if v.variant_id is null then select stock_qty into v_qty from public.store_products where id = v.product_id;
  else select stock_qty into v_qty from public.product_variants where id = v.variant_id for update; end if;
  v_new := v_qty - v.delta;
  if v_new < 0 or v_new > 1000000 then raise exception 'reversal would invalidate stock balance' using errcode = '22023'; end if;
  if v.variant_id is null then update public.store_products set stock_qty = v_new, updated_at = now() where id = v.product_id;
  else update public.product_variants set stock_qty = v_new where id = v.variant_id; end if;
  insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,created_by,reversal_of)
    values (v.store_id,v.product_id,v.variant_id,-v.delta,'ajuste','Estorno: ' || trim(p_reason),(select auth.uid()),v.id);
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v.store_id,(select auth.uid()),'stock.reversed',jsonb_build_object('movement_id',v.id,'delta',-v.delta,'stock_qty',v_new,'reason',trim(p_reason)));
  return v_new;
end; $$;
