CREATE OR REPLACE FUNCTION private.rate_text(p_rate numeric) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select replace(round(p_rate * 100, 2)::text, '.', ',') || '%'
$$;
