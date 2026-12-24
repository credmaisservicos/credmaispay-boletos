CREATE OR REPLACE FUNCTION private.customer_similarity_phone(p_phone text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $_$
  select regexp_replace(regexp_replace(p_phone,'\D','','g'),'^55([0-9]{10,11})$','\1')
$_$;
