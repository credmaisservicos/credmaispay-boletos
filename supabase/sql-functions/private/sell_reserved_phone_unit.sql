CREATE OR REPLACE FUNCTION private.sell_reserved_phone_unit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications; v_unit public.store_phone_units;
begin
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  if not found or v_app.phone_unit_id is null then
    if exists(select 1 from public.store_products p where p.id=v_app.product_id and p.store_id=new.store_id and p.imei_tracked) then
      raise exception 'cellular sale requires a reserved IMEI' using errcode='P0I01';
    end if;
    return new;
  end if;
  select * into v_unit from public.store_phone_units where id=v_app.phone_unit_id and store_id=new.store_id
    and product_id=v_app.product_id and variant_id is not distinct from v_app.variant_id for update;
  if not found or v_unit.reserved_application_id is distinct from v_app.id or v_unit.sale_id is not null then
    raise exception 'reserved IMEI is no longer available' using errcode='P0I02';
  end if;
  update public.store_phone_units set reserved_application_id=null,sale_id=new.id where id=v_unit.id;
  return new;
end; $$;
