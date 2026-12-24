CREATE OR REPLACE FUNCTION private.guard_sale_delivery_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.sale_id is distinct from old.sale_id or new.store_id is distinct from old.store_id then
    raise exception 'delivery identity is immutable' using errcode = '22023';
  end if;
  if old.delivered_on is not null and new.delivered_on is null then
    raise exception 'delivery evidence cannot be cleared' using errcode = '22023';
  end if;
  return new;
end;
$$;
