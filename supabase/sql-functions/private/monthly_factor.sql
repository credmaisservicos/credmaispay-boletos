CREATE OR REPLACE FUNCTION private.monthly_factor(p_frequency text) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case p_frequency when 'weekly' then 52.0 / 12 when 'fortnightly' then 26.0 / 12 else 1 end
$$;
