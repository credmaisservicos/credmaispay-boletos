CREATE OR REPLACE FUNCTION private.before_reminder_days(p_days integer) RETURNS integer[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when p_days > 1 then array[p_days, 1] when p_days = 1 then array[1] else '{}'::integer[] end;
$$;
