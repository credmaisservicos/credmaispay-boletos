CREATE OR REPLACE FUNCTION private.return_cancelled_phone_unit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status='cancelled' and old.status is distinct from 'cancelled' then
    update public.store_phone_units set sale_id=null
      where sale_id=new.id;
  end if;
  return new;
end; $$;
