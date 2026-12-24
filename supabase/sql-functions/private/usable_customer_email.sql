CREATE OR REPLACE FUNCTION private.usable_customer_email(p_email text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $_$
  select case when trim(p_email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    and trim(p_email) !~* '@cliente[.]invalid$' then trim(p_email) end
$_$;
