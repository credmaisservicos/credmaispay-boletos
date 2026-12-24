CREATE OR REPLACE FUNCTION private.preserve_sale_customer_price() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.cash_price_cents is distinct from old.cash_price_cents or (old.cash_price_cents is not null and
    row(new.sale_amount_cents,new.commission_cents,new.commission_rate_bps,new.entry_cents) is distinct from
    row(old.sale_amount_cents,old.commission_cents,old.commission_rate_bps,old.entry_cents)) then
    raise exception 'sale customer price is immutable' using errcode='P0C01';
  end if;
  return new;
end;
$$;
