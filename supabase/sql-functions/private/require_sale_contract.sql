CREATE OR REPLACE FUNCTION private.require_sale_contract() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (
    select 1 from public.sale_contracts
    where sale_id = new.id and status <> 'cancelled'
  ) then
    raise exception 'sale contract required' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
