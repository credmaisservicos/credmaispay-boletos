CREATE OR REPLACE FUNCTION private.evolution_br_number(p_phone text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $_$
  select case when value ~ '^[0-9]{10,11}$' then '55' || value
    when value ~ '^55[0-9]{10,11}$' then value end
  from (select regexp_replace(p_phone, '[^0-9]', '', 'g') as value) digits;
$_$;
