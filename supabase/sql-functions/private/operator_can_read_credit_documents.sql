CREATE OR REPLACE FUNCTION private.operator_can_read_credit_documents() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select private.operator_can('credit')
$$;
