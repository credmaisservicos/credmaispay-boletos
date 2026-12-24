CREATE OR REPLACE FUNCTION private.is_legacy_customer_import_email(p_cpf text, p_email text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select coalesce(p_cpf ~ '^[0-9]{11}$' and p_email='sem-email+'||p_cpf||'@cliente.invalid',false)
$_$;
