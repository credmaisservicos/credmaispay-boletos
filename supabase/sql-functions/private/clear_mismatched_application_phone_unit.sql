CREATE OR REPLACE FUNCTION private.clear_mismatched_application_phone_unit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.phone_unit_id is not null and (new.product_id is distinct from old.product_id
    or new.variant_id is distinct from old.variant_id) then
    update public.store_phone_units set reserved_application_id=null
      where id=old.phone_unit_id and reserved_application_id=old.id and sale_id is null;
    new.phone_unit_id:=null;
  end if;
  return new;
end; $$;
