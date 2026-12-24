CREATE OR REPLACE FUNCTION private.bureau_store_price(p_price_cents bigint, p_markup_bps integer) RETURNS bigint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select (p_price_cents * (10000 + p_markup_bps) + 5000) / 10000
$$;
