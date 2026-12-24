CREATE OR REPLACE FUNCTION public.end_customer_registration(p_session_hash text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update private.customer_registration_challenges set session_hash = null, expires_at = now() where session_hash = p_session_hash
$$;
