CREATE OR REPLACE FUNCTION public.register_store_phone_unit(p_product_id uuid, p_variant_id uuid, p_imei_primary text, p_imei_secondary text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_primary text := regexp_replace(coalesce(p_imei_primary, ''), '\D', '', 'g');
  v_secondary text := nullif(regexp_replace(coalesce(p_imei_secondary, ''), '\D', '', 'g'), '');
  v_unit uuid;
  v_lock text;
begin
  if v_store is null or not (select private.store_can('produtos_editar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if length(v_primary) <> 15 or (v_secondary is not null and length(v_secondary) <> 15)
    or (v_secondary is not null and v_primary = v_secondary) then
    raise exception 'invalid IMEI' using errcode = '22023';
  end if;
  for v_lock in select distinct x from unnest(array[v_primary,v_secondary]) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended(v_lock, 0));
  end loop;
  perform 1 from public.store_products p where p.id = p_product_id and p.store_id = v_store
    and p.imei_tracked and p.track_stock and p.kind = 'product' for update;
  if not found or not exists (select 1 from public.stores s where s.id = v_store and s.segment = 'celulares') then
    raise exception 'IMEI tracking is not enabled for this product' using errcode = '22023';
  end if;
  if p_variant_id is not null and not exists (select 1 from public.product_variants v where v.id = p_variant_id
    and v.product_id = p_product_id and v.store_id = v_store and v.active) then
    raise exception 'variant not found' using errcode = '22023';
  end if;
  if p_variant_id is null and exists(select 1 from public.product_variants v where v.product_id=p_product_id and v.active) then
    raise exception 'variant required' using errcode='22023';
  end if;
  if exists (select 1 from public.store_phone_units u
    where u.imei_primary in (v_primary, v_secondary) or u.imei_secondary in (v_primary, v_secondary)) then
    raise exception 'IMEI already registered' using errcode = '23505';
  end if;
  insert into public.store_phone_units(store_id, product_id, variant_id, imei_primary, imei_secondary, created_by)
  values(v_store, p_product_id, p_variant_id, v_primary, v_secondary, (select auth.uid())) returning id into v_unit;
  if p_variant_id is null then
    update public.store_products set stock_qty=stock_qty+1,updated_at=now() where id=p_product_id and store_id=v_store;
  else
    update public.product_variants set stock_qty=stock_qty+1 where id=p_variant_id and product_id=p_product_id and store_id=v_store;
  end if;
  insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,created_by)
  values(v_store,p_product_id,p_variant_id,1,'entrada','Unidade cadastrada por IMEI',(select auth.uid()));
  return v_unit;
end; $$;
