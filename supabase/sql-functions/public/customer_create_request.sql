CREATE OR REPLACE FUNCTION public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text) RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select private.create_bound_customer_request(private.customer_session_cpf(p_token), p_kind, p_sale_id, p_message);
$$;
