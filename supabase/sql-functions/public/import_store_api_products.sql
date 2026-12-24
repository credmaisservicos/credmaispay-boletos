CREATE OR REPLACE FUNCTION public.import_store_api_products(p_key_id uuid, p_idempotency_key text, p_rows jsonb, p_mode text) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.import_store_api_batch(p_key_id,'products.import',p_idempotency_key,p_rows,p_mode,null);
$$;
