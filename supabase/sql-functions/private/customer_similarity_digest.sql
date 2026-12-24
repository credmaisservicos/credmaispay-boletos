CREATE OR REPLACE FUNCTION private.customer_similarity_digest(p_reason text, p_value text) RETURNS bytea
    LANGUAGE sql STABLE STRICT
    SET search_path TO ''
    AS $$
  select extensions.hmac(convert_to(p_reason||':'||p_value,'UTF8'),k.key,'sha256') from private.customer_similarity_key k where k.singleton
$$;
