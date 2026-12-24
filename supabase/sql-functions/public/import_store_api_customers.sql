CREATE OR REPLACE FUNCTION public.import_store_api_customers(p_key_id uuid, p_idempotency_key text, p_rows jsonb, p_mode text, p_basis_confirmed boolean) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.import_store_api_batch(p_key_id,'customers.import',p_idempotency_key,p_rows,p_mode,p_basis_confirmed);
$$;
