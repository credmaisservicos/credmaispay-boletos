CREATE OR REPLACE FUNCTION private.operator_portfolio_bucket(p_days_late integer) RETURNS integer
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $$
  select case when p_days_late<=0 then 0 when p_days_late<=30 then 1 when p_days_late<=60 then 2
    when p_days_late<=90 then 3 when p_days_late<=180 then 4 else 5 end;
$$;
