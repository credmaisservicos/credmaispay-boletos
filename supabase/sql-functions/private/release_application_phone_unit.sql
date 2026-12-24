CREATE OR REPLACE FUNCTION private.release_application_phone_unit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status in ('rejected','cancelled','expired') and old.status is distinct from new.status then
    update public.store_phone_units set reserved_application_id=null
      where reserved_application_id=new.id and sale_id is null;
  end if;
  return new;
end; $$;
