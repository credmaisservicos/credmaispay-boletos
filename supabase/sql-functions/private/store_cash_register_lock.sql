CREATE OR REPLACE FUNCTION private.store_cash_register_lock(p_store uuid) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select pg_advisory_xact_lock(hashtextextended('store-cash-register:'||p_store::text,0));
$$;
