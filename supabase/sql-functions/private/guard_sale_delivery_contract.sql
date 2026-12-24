CREATE OR REPLACE FUNCTION private.guard_sale_delivery_contract() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.delivered_on is not null
    and (tg_op = 'INSERT' or old.delivered_on is null)
    and exists (select 1 from public.sale_contracts c where c.sale_id = new.sale_id and c.status <> 'accepted') then
    raise exception 'contract not accepted' using errcode = 'P0D01', hint = 'delivery requires the accepted contract';
  end if;
  return new;
end;
$$;
