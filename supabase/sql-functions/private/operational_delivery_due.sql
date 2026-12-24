CREATE OR REPLACE FUNCTION private.operational_delivery_due(p_key text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select not exists (select 1 from public.operational_deliveries d where d.delivery_key = p_key
    and not (d.status = 'pending' or (d.status = 'failed' and d.attempts < 5 and d.retry_after <= now())));
$$;
