CREATE OR REPLACE FUNCTION private.guard_imei_tracked_product() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.imei_tracked then
    if new.kind <> 'product' or not new.track_stock
      or not exists (select 1 from public.stores s where s.id = new.store_id and s.segment = 'celulares') then
      raise exception 'IMEI control is only available for stocked cellular products' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.imei_tracked is distinct from new.imei_tracked then
    if new.imei_tracked and exists (select 1 from public.applications a where a.product_id = old.id
      and a.status in ('submitted','in_review','needs_information','approved')) then
      raise exception 'resolve open applications before enabling IMEI control' using errcode = '55000';
    end if;
    if not new.imei_tracked and (exists (select 1 from public.store_phone_units u where u.product_id = old.id)
      or exists (select 1 from public.applications a where a.product_id = old.id and a.phone_unit_id is not null)) then
      raise exception 'IMEI control cannot be disabled after registering devices' using errcode = '55000';
    end if;
    if new.imei_tracked and exists (select 1 from public.stock_transfers t where t.status='em_transito'
      and (t.from_product_id=old.id or t.to_product_id=old.id)) then
      raise exception 'finish stock transfers before enabling IMEI control' using errcode = '55000';
    end if;
  end if;
  if new.imei_tracked and (tg_op = 'INSERT' or not coalesce(old.imei_tracked,false))
    and (new.stock_qty <> 0 or exists(select 1 from public.product_variants v where v.product_id=new.id and v.stock_qty<>0)) then
    raise exception 'set product and variant stock to zero before enabling IMEI control' using errcode='55000';
  end if;
  return new;
end; $$;
