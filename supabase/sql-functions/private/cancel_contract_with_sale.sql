CREATE OR REPLACE FUNCTION private.cancel_contract_with_sale() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.sale_contracts set status = 'cancelled' where sale_id = new.id and status = 'pending';
  end if;
  return new;
end;
$$;
