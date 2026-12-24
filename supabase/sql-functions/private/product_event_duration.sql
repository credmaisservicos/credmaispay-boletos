CREATE OR REPLACE FUNCTION private.product_event_duration(p_started timestamp with time zone, p_finished timestamp with time zone) RETURNS integer
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $$
  select case when not isfinite(p_started) or not isfinite(p_finished) then null
    when extract(epoch from p_finished-p_started) between 0 and 2592000
    then floor(extract(epoch from p_finished-p_started)/60)::integer end;
$$;
