CREATE OR REPLACE FUNCTION private.operator_function_safe_support_text(p_text text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $_$
  select regexp_replace(p_text,'(^|[^0-9])[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}(?=$|[^0-9])','\1***.***.***-**','g')
$_$;
