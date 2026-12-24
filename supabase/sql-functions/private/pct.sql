CREATE OR REPLACE FUNCTION private.pct(p_bps integer) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select translate(trim(to_char(p_bps / 100.0, 'FM990D00')), ',.', '.,') || '%'
$$;
