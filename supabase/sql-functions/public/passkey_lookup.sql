CREATE OR REPLACE FUNCTION public.passkey_lookup(p_credential_id text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('public_key', public_key, 'counter', counter, 'transports', transports)
  from public.customer_passkeys where credential_id = p_credential_id
$$;
